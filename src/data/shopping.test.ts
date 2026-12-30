import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { shoppingTicks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { PlanInput } from "@/plans/plan";
import type { Recipe } from "@/types/recipe";
import { addFromFreezer, addToFreezer, freezeLeftovers } from "./freezer";
import { deleteHousehold } from "./households";
import { addEntry, addLeftovers, addMeals, copyPlan, createPlan, deletePlan, removeEntry, updatePlan } from "./plans";
import { saveRecipe } from "./recipes";
import { getShoppingList, setShoppingTick } from "./shopping";
import { twoHouseholds, type TwoHouseholds } from "./test-fixtures";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));

// Serves 4: 400 g pasta, half a lemon.
const tunaPasta: Recipe = JSON.parse(
  readFileSync(new URL("../../examples/lemony-tuna-tomato-caper-pasta.json", import.meta.url), "utf8"),
);
const thisWeek: PlanInput = { name: "This week", startDate: "2026-10-12", days: 7, people: 2 };
const PASTA = "dried-goods:dried pasta";

let h: TwoHouseholds;
let recipe: string;
let plan: string;
let cook: string;

beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  recipe = (await saveRecipe(h.a, tunaPasta)).id;
  plan = await createPlan(h.a, thisWeek);
  cook = (await addEntry(h.a, plan, { dayIndex: 0, slot: "dinner", recipeId: recipe }))!;
});

async function pasta(ctx = h.a, planId = plan) {
  const list = await getShoppingList(ctx, planId);
  return list!.sections.flatMap((s) => s.items).find((i) => i.key === PASTA);
}
const tickRows = () => mocks.db.select().from(shoppingTicks);

describe("the list", () => {
  it("has the whole recipe for each cook, and where it's for", async () => {
    const item = (await pasta())!;
    expect(item.amounts).toEqual({ g: 400 });
    expect(item.uses).toEqual([
      expect.objectContaining({ entryId: cook, date: "2026-10-12", slot: "dinner", servings: 4, recipe: { slug: tunaPasta.id, name: tunaPasta.name } }),
    ]);
    await addEntry(h.a, plan, { dayIndex: 3, slot: "lunch", recipeId: recipe });
    expect((await pasta())!.amounts).toEqual({ g: 800 });
  });

  it("buys for the servings chosen for a cook, once for all its meals (PP-379)", async () => {
    await removeEntry(h.a, cook);
    await addMeals(h.a, plan, { recipeId: recipe, servings: 6, meals: [{ dayIndex: 1, slot: "dinner" }, { dayIndex: 2, slot: "dinner" }] });
    expect((await pasta())!).toMatchObject({ amounts: { g: 600 }, uses: [{ servings: 6 }] });
  });

  it("buys nothing for leftovers or meals from the freezer", async () => {
    await addLeftovers(h.a, plan, { dayIndex: 1, slot: "lunch", cookId: cook });
    const batch = (await addToFreezer(h.a, { recipeId: recipe, servings: 4, frozenOn: "2026-10-01" }, "2026-10-12"))!;
    await addFromFreezer(h.a, plan, { dayIndex: 4, slot: "dinner", itemId: batch });
    expect((await pasta())!.amounts).toEqual({ g: 400 });
  });

  it("buys more when more is planned from a cook than it makes", async () => {
    // 2 eaten, 1 planned for later and 1 frozen; then 4 people instead of 2: 4 + 2 + 1.
    await addLeftovers(h.a, plan, { dayIndex: 1, slot: "lunch", cookId: cook, portionsPerPerson: 0.5 });
    await freezeLeftovers(h.a, cook, 1);
    expect((await pasta())!.amounts).toEqual({ g: 400 });
    await updatePlan(h.a, plan, { ...thisWeek, people: 4 });
    expect((await pasta())!.amounts).toEqual({ g: 700 });
  });

  it("is empty for a plan with nothing in it, and null for no plan", async () => {
    await removeEntry(h.a, cook);
    expect((await getShoppingList(h.a, plan))!.sections).toEqual([]);
    expect(await getShoppingList(h.a, crypto.randomUUID())).toBeNull();
    expect(await getShoppingList(h.a, "not-an-id")).toBeNull();
  });
});

describe("ticks", () => {
  it("are shared by the household, and ticking or unticking twice is fine", async () => {
    expect(await setShoppingTick(h.a, plan, PASTA, { g: 400 })).toBe(true);
    expect(await setShoppingTick(h.aMember, plan, PASTA, { g: 400 })).toBe(true);
    expect((await pasta(h.aMember))!.ticked).toBe(true);
    expect(await setShoppingTick(h.aMember, plan, PASTA, null)).toBe(true);
    expect(await setShoppingTick(h.a, plan, PASTA, null)).toBe(true);
    expect((await pasta())!.ticked).toBe(false);
  });

  it("come off when the plan needs more, and count again when it doesn't", async () => {
    await setShoppingTick(h.a, plan, PASTA, { g: 400 });
    const second = (await addEntry(h.a, plan, { dayIndex: 3, slot: "lunch", recipeId: recipe }))!;
    expect(await pasta()).toMatchObject({ ticked: false, moreThan: "400\u00a0g" });
    await removeEntry(h.a, second);
    expect((await pasta())!.ticked).toBe(true);
    await removeEntry(h.a, cook);
    await addEntry(h.a, plan, { dayIndex: 0, slot: "dinner", recipeId: recipe });
    expect((await pasta())!.ticked).toBe(true);
  });

  it("belong to one plan: a copy starts unticked, and deleting the plan or household deletes them", async () => {
    await setShoppingTick(h.a, plan, PASTA, { g: 400 });
    const copy = (await copyPlan(h.a, plan, { ...thisWeek, startDate: "2026-10-19" }))!;
    expect((await pasta(h.a, copy))!.ticked).toBe(false);
    await deletePlan(h.a, plan);
    expect(await tickRows()).toEqual([]);
    await setShoppingTick(h.a, copy, PASTA, { g: 400 });
    await deleteHousehold(h.a, "Household A");
    expect(await tickRows()).toEqual([]);
  });

  it("refuses anything that isn't an item and its amounts", async () => {
    expect(await setShoppingTick(h.a, plan, "", {})).toBe(false);
    expect(await setShoppingTick(h.a, plan, "x".repeat(201), {})).toBe(false);
    expect(await setShoppingTick(h.a, plan, PASTA, { g: -1 })).toBe(false);
    expect(await setShoppingTick(h.a, plan, PASTA, { stone: 1 } as never)).toBe(false);
    expect(await setShoppingTick(h.a, "not-an-id", PASTA, {})).toBe(false);
    expect(await tickRows()).toEqual([]);
  });

  it("stops at a limit no real list reaches", async () => {
    await mocks.db.insert(shoppingTicks).values(Array.from({ length: 2000 }, (_, i) => ({ planId: plan, key: `other:${i}`, amounts: {} })));
    expect(await setShoppingTick(h.a, plan, PASTA, { g: 400 })).toBe(false);
  });
});

describe("another household", () => {
  it("can't read, tick or untick a plan's list", async () => {
    await setShoppingTick(h.a, plan, PASTA, { g: 400 });
    expect(await getShoppingList(h.b, plan)).toBeNull();
    expect(await setShoppingTick(h.b, plan, "fruit-veg:lemon", { each: 1 })).toBe(false);
    expect(await setShoppingTick(h.b, plan, PASTA, { g: 1 })).toBe(false);
    expect(await setShoppingTick(h.b, plan, PASTA, null)).toBe(false);
    const ticks = await mocks.db.select().from(shoppingTicks).where(eq(shoppingTicks.planId, plan));
    expect(ticks).toEqual([expect.objectContaining({ key: PASTA, amounts: { g: 400 } })]);
  });
});
