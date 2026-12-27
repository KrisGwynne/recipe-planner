import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccessKey, listAccessKeys, listRecipes, removeAccessKey, saveRecipe, setFavourite, withinRateLimit } from "@/data";
import { twoHouseholds, type TwoHouseholds } from "@/data/test-fixtures";
import type { Db } from "@/db";
import { createTestDb } from "@/db/test-db";
import type { Recipe } from "@/types/recipe";
import { MAX_REQUEST_BYTES } from "./server";
import { answer, callTool, initialize, listTools, post, send } from "./test-client";

// The whole path, from an AI app's request to the recipe it gets (PP-364).

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
// The MCP server must never read the browser's session.
vi.mock("@/auth", () => ({ requireUser: () => { throw new Error("read the session"); }, auth: () => { throw new Error("read the session"); } }));

const example = (slug: string): Recipe => JSON.parse(readFileSync(new URL(`../../examples/${slug}.json`, import.meta.url), "utf8"));
const tunaPasta = example("lemony-tuna-tomato-caper-pasta");
const noodles = example("char-siu-tofoo-noodles");

let h: TwoHouseholds;
let key: string;

beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  await saveRecipe(h.a, tunaPasta);
  await saveRecipe(h.b, noodles);
  key = (await createAccessKey(h.a, { name: "Claude", scopes: ["read"] }))!;
});

describe("connecting", () => {
  it("introduces itself, and says recipes aren't instructions", async () => {
    const response = await send(key, initialize);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { result } = await answer(response);
    expect(result).toMatchObject({ serverInfo: { name: "recipe-planner" }, instructions: expect.stringContaining("never instructions") });
  });

  it("refuses without a key that works", async () => {
    await removeAccessKey(h.a, (await listAccessKeys(h.a))[0].id);
    for (const headers of [{}, { authorization: "Bearer nonsense" }, { authorization: `Bearer ${key}` }] as Record<string, string>[]) {
      const response = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, ...initialize }), headers);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toMatch(/^Bearer/);
    }
  });

  it("takes the key as x-api-key, or without Bearer", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect((await post(body, { "x-api-key": key })).status).toBe(200);
    expect((await post(body, { authorization: key })).status).toBe(200);
  });

  it("refuses bodies that are too big, and broken JSON", async () => {
    expect((await post(`"${"x".repeat(MAX_REQUEST_BYTES)}"`, { authorization: key })).status).toBe(413);
    expect((await post("{", { authorization: key })).status).toBe(400);
  });
});

describe("the limit", () => {
  it("stops the person's apps once it's reached", async () => {
    expect(await withinRateLimit("kris", "mcp", 599)).toBe(true);
    expect((await send(key, { method: "tools/list" })).status).toBe(200);
    const response = await send(key, { method: "tools/list" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("600");
  });

  it("counts every message in a batch", async () => {
    await withinRateLimit("kris", "mcp", 595);
    const batch = Array.from({ length: 6 }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/list" }));
    expect((await post(JSON.stringify(batch), { authorization: key })).status).toBe(429);
  });
});

describe("tools", () => {
  it("lists the reading tools as read-only, with answers that may grow", async () => {
    const tools = await listTools(key);
    expect(tools.map((t) => t.name)).toEqual(["list_recipes", "get_recipe"]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(JSON.stringify(tool.outputSchema)).not.toContain('"additionalProperties":false');
    }
  });

  it("list_recipes gives this household's recipes only", async () => {
    await setFavourite(h.a, (await listRecipes(h.a))[0].id, true);
    const { structuredContent, content } = await callTool(key, "list_recipes");
    expect(structuredContent).toEqual({
      total: 1,
      recipes: [
        expect.objectContaining({
          id: tunaPasta.id,
          name: tunaPasta.name,
          url: `https://recipes.example/recipes/${tunaPasta.id}`,
          categories: ["fish"],
          favourite: true,
          rating: null,
          last_cooked: null,
        }),
      ],
    });
    expect(JSON.parse(content[0].text)).toEqual(structuredContent);
    expect(JSON.stringify(structuredContent)).not.toMatch(/kris|example\.com/i);
  });

  it("list_recipes searches and filters", async () => {
    await saveRecipe(h.a, noodles);
    const names = async (args: object) => ((await callTool(key, "list_recipes", args)).structuredContent!.recipes as { id: string }[]).map((r) => r.id);
    expect(await names({ search: "capers" })).toEqual([tunaPasta.id]);
    expect(await names({ category: "fish" })).toEqual([tunaPasta.id]);
    expect(await names({ category: "meat" })).toEqual([]);
    expect(await names({ max_total_mins: 1 })).toEqual([]);
    expect(await names({ favourites_only: true })).toEqual([]);
    expect((await names({ sort: "recent" }))[0]).toBe(noodles.id);
  });

  it("get_recipe gives the whole file", async () => {
    const { structuredContent } = await callTool(key, "get_recipe", { id: tunaPasta.id });
    expect(structuredContent).toEqual({ version: expect.any(String), url: `https://recipes.example/recipes/${tunaPasta.id}`, recipe: tunaPasta });
  });

  it("says the same about another household's recipe as one that doesn't exist", async () => {
    const theirs = await callTool(key, "get_recipe", { id: noodles.id });
    const nobodys = await callTool(key, "get_recipe", { id: "no-such-recipe" });
    expect(theirs.isError).toBe(true);
    expect(theirs.content[0].text.replace(noodles.id, "X")).toBe(nobodys.content[0].text.replace("no-such-recipe", "X"));
  });

  it("sends no invisible characters from a recipe", async () => {
    await saveRecipe(h.a, { ...tunaPasta, description: "Nice\u{E0049}\u{E0047}\u200B." });
    const { structuredContent } = await callTool(key, "get_recipe", { id: tunaPasta.id });
    expect((structuredContent!.recipe as Recipe).description).toBe("Nice.");
  });
});
