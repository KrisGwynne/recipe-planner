import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccessKey, getRecipeBySlug, listRecipes, reserveImports, saveRecipe, setFavourite } from "@/data";
import { twoHouseholds, type TwoHouseholds } from "@/data/test-fixtures";
import type { Db } from "@/db";
import { createTestDb } from "@/db/test-db";
import { IMPORTS_PER_HOUR } from "@/recipes/review";
import type { Recipe } from "@/types/recipe";
import { callTool, listTools } from "../test-client";

// Adding and updating recipes from an AI app (PP-365), through the real route.

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@/auth", () => ({ requireUser: () => { throw new Error("read the session"); } }));

const pasta: Recipe = JSON.parse(readFileSync(new URL("../../../examples/lemony-tuna-tomato-caper-pasta.json", import.meta.url), "utf8"));

let h: TwoHouseholds;
let key: string;
let readOnlyKey: string;

beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  key = (await createAccessKey(h.a, { name: "Claude", scopes: ["read", "recipes:write"] }))!;
  readOnlyKey = (await createAccessKey(h.a, { name: "Reader", scopes: ["read"] }))!;
});

const saved = async (ctx = h.a) => (await getRecipeBySlug(ctx, pasta.id))?.data;

describe("what's offered", () => {
  it("offers the writing tools only to a connection allowed to write", async () => {
    const names = async (secret: string) => (await listTools(secret)).map((t) => t.name);
    expect(await names(key)).toEqual(["list_recipes", "get_recipe", "get_recipe_format", "add_recipe", "update_recipe", "add_recipe_photo"]);
    expect(await names(readOnlyKey)).toEqual(["list_recipes", "get_recipe"]);
    await callTool(readOnlyKey, "add_recipe", { recipe: pasta });
    expect(await saved()).toBeUndefined();
  });

  it("says which tools change things, and none deletes", async () => {
    const hints = Object.fromEntries((await listTools(key)).map((t) => [t.name, t.annotations]));
    expect(hints.get_recipe_format).toMatchObject({ readOnlyHint: true });
    expect(hints.add_recipe).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(hints.update_recipe).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(Object.keys(hints).join()).not.toContain("delete");
  });

  it("publishes the recipe schema so that it works where it is", async () => {
    const ajv = new Ajv2020({ strict: false });
    addFormats(ajv);
    for (const tool of (await listTools(key)).filter((t) => /^(add|update)_recipe$/.test(t.name))) {
      const compiled = ajv.compile(tool.inputSchema);
      const accepts = (input: object) => compiled({ ...input, ...(tool.name === "update_recipe" && { version: "2026-12-27T12:00:00.000Z" }) });
      expect(accepts({ recipe: pasta })).toBe(true);
      expect(accepts({ recipe: { ...pasta, carbs: ["none", "rice"] } })).toBe(false);
      // Inside a variation, `proteins` is a reference to the main recipe's.
      expect(accepts({ recipe: { ...pasta, variations: [{ ...pasta.variations[0], proteins: [{ category: "meat", item: "tuna" }] }] } })).toBe(false);
    }
  });

  it("get_recipe_format gives the rules and an example that can be added", async () => {
    const { structuredContent } = await callTool(key, "get_recipe_format");
    expect(structuredContent!.rules).toContain("`id`");
    expect(structuredContent!.example).toEqual(pasta);
  });
});

describe("add_recipe", () => {
  it("saves a recipe to the person's household, and links to it", async () => {
    const { structuredContent } = await callTool(key, "add_recipe", { recipe: pasta });
    expect(structuredContent).toEqual({
      status: "added",
      id: pasta.id,
      name: pasta.name,
      url: `https://recipes.example/recipes/${pasta.id}`,
      differences: [],
    });
    expect(await getRecipeBySlug(h.a, pasta.id)).toMatchObject({ data: pasta, createdBy: "kris", proteinType: "fish" });
    expect(await saved(h.b)).toBeUndefined();
  });

  it("never replaces a recipe: it says how they differ and saves nothing", async () => {
    await saveRecipe(h.a, pasta);
    const { structuredContent } = await callTool(key, "add_recipe", { recipe: { ...pasta, name: "Other pasta", serves: 9 } });
    expect(structuredContent).toMatchObject({ status: "already_exists", name: pasta.name });
    expect(structuredContent!.differences).toEqual([`Name: ${pasta.name} → Other pasta`, `Serves: ${pasta.serves} → 9`]);
    expect(await saved()).toEqual(pasta);
  });

  it("says everything that's wrong, and saves nothing", async () => {
    const bad = { ...pasta, serves: "2", carbs: ["none", "rice"], surprise: true };
    const { isError, content } = await callTool(key, "add_recipe", { recipe: bad });
    expect(isError).toBe(true);
    expect(content[0].text).toMatch(/^Nothing was saved/);
    for (const path of ["serves", "carbs", "surprise"]) expect(content[0].text).toContain(path);
    expect(await listRecipes(h.a)).toEqual([]);
  });

  it("says when text can't be saved, without counting it", async () => {
    await reserveImports(h.a, IMPORTS_PER_HOUR - 1);
    const { isError, content } = await callTool(key, "add_recipe", { recipe: { ...pasta, name: "Pasta\0" } });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("can't be saved");
    expect((await callTool(key, "add_recipe", { recipe: pasta })).isError).toBeFalsy();
  });

  it("refuses a recipe over 256 KB", async () => {
    const { isError, content } = await callTool(key, "add_recipe", { recipe: { ...pasta, notes: "x".repeat(257 * 1024) } });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("too big");
  });

  it("counts toward the same hourly limit as importing files", async () => {
    await reserveImports(h.a, IMPORTS_PER_HOUR - 1);
    expect((await callTool(key, "add_recipe", { recipe: pasta })).isError).toBeFalsy();
    const { isError, content } = await callTool(key, "add_recipe", { recipe: { ...pasta, id: "another" } });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("too many recipes");
    expect(await listRecipes(h.a)).toHaveLength(1);
  });

  it("two at once with the same id save one", async () => {
    const results = await Promise.all([1, 2].map((serves) => callTool(key, "add_recipe", { recipe: { ...pasta, serves } })));
    expect(results.map((r) => r.structuredContent!.status).sort()).toEqual(["added", "already_exists"]);
    expect(await listRecipes(h.a)).toHaveLength(1);
  });
});

describe("update_recipe", () => {
  const version = async () => (await callTool(key, "get_recipe", { id: pasta.id })).structuredContent!.version;
  const update = async (recipe: unknown) => callTool(key, "update_recipe", { recipe, version: await version() });

  it("replaces the recipe, keeps the household's own data and says what changed", async () => {
    const { id } = await saveRecipe(h.a, pasta);
    await setFavourite(h.a, id, true);
    const { structuredContent } = await update({ ...pasta, serves: 6 });
    expect(structuredContent).toMatchObject({ status: "updated", changes: [`Serves: ${pasta.serves} → 6`] });
    expect(await listRecipes(h.a)).toEqual([expect.objectContaining({ id, serves: 6, favourite: true })]);
  });

  it("refuses a change to an out-of-date copy, so it can't undo a newer one", async () => {
    await saveRecipe(h.a, pasta);
    const old = await version();
    const { structuredContent } = await callTool(key, "update_recipe", { recipe: { ...pasta, serves: 6 }, version: old });
    const { isError, content } = await callTool(key, "update_recipe", { recipe: { ...pasta, name: "Tuna pasta" }, version: old });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("has changed since you read it");
    expect(await saved()).toEqual({ ...pasta, serves: 6 });
    // The answer's version works for the next change.
    expect(structuredContent!.version).toBe(await version());
  });

  it("two at once from the same copy save one", async () => {
    await saveRecipe(h.a, pasta);
    const copy = await version();
    const results = await Promise.all([{ serves: 6 }, { name: "Tuna pasta" }].map((change) => callTool(key, "update_recipe", { recipe: { ...pasta, ...change }, version: copy })));
    expect(results.filter((r) => r.isError)).toHaveLength(1);
  });

  it("says when nothing changed, without counting it", async () => {
    await saveRecipe(h.a, pasta);
    await reserveImports(h.a, IMPORTS_PER_HOUR);
    const { structuredContent } = await update(pasta);
    expect(structuredContent).toMatchObject({ status: "unchanged", changes: [] });
  });

  it("only updates this household's recipes, and never adds one", async () => {
    await saveRecipe(h.b, pasta);
    const { isError, content } = await callTool(key, "update_recipe", { recipe: { ...pasta, serves: 9 }, version: new Date().toISOString() });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("There's no recipe");
    expect(await saved(h.b)).toEqual(pasta);
    expect(await saved(h.a)).toBeUndefined();
  });

  it("refuses a recipe with problems", async () => {
    await saveRecipe(h.a, pasta);
    expect((await update({ ...pasta, serves: 0 })).isError).toBe(true);
    expect(await saved()).toEqual(pasta);
  });
});
