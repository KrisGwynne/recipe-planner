import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { weeklyItems, weeklySkips } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { PlanInput } from "@/plans/plan";
import { deleteHousehold } from "./households";
import { copyPlan, createPlan, deletePlan } from "./plans";
import { getShoppingList, setShoppingTick } from "./shopping";
import { twoHouseholds, type TwoHouseholds } from "./test-fixtures";
import {
  addWeeklyItems,
  hasWeeklyShop,
  hideWeeklyPrompt,
  listWeeklyItems,
  removeWeeklyItem,
  restoreWeeklyItem,
  setWeeklySkip,
  updateWeeklyItem,
} from "./weekly-shop";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));

const week: PlanInput = { name: "This week", startDate: "2026-10-12", days: 7, people: 2 };
let h: TwoHouseholds;
let plan: string;

beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  plan = await createPlan(h.a, week);
});

const names = async (ctx = h.a) => (await listWeeklyItems(ctx)).map((i) => i.name).sort();
const idOf = async (name: string, ctx = h.a) => (await listWeeklyItems(ctx)).find((i) => i.name === name)!.id;
const onList = async (planId = plan) => (await getShoppingList(h.a, planId))!.sections.flatMap((s) => s.items);

describe("the weekly shop", () => {
  it("takes a pasted list, skipping what's there, and is shared by the household", async () => {
    expect(await hasWeeklyShop(h.a)).toBe(false);
    expect(await addWeeklyItems(h.a, "- Bread\n- Milk\n- Juice")).toEqual({ added: 3, already: 0 });
    expect(await addWeeklyItems(h.aMember, "breads\nBananas")).toEqual({ added: 1, already: 1 });
    expect(await addWeeklyItems(h.a, "milk")).toEqual({ added: 0, already: 1 });
    expect(await names(h.aMember)).toEqual(["Bananas", "Bread", "Juice", "Milk"]);
    expect((await listWeeklyItems(h.a)).find((i) => i.name === "Milk")).toMatchObject({ aisle: "dairy-eggs", amount: "" });
    expect(await hasWeeklyShop(h.a)).toBe(true);
  });

  it("refuses nothing, too much, and names that are too long", async () => {
    for (const text of ["", " - \n", "x".repeat(81), "x".repeat(20_001), Array.from({ length: 201 }, (_, i) => `thing ${i}`).join("\n")]) {
      expect(await addWeeklyItems(h.a, text)).toEqual({ error: expect.any(String) });
    }
    expect(await addWeeklyItems(h.a, 5 as never)).toEqual({ error: expect.any(String) });
    expect(await names()).toEqual([]);
  });

  it("changes an item, but not into another one or something invalid", async () => {
    await addWeeklyItems(h.a, "Milk\nBread");
    const milk = await idOf("Milk");
    expect(await updateWeeklyItem(h.a, milk, { name: " Oat  milk ", amount: "2 cartons", aisle: "chilled" })).toBeNull();
    expect((await listWeeklyItems(h.a)).find((i) => i.id === milk)).toEqual({ id: milk, name: "Oat milk", amount: "2 cartons", aisle: "chilled" });
    expect(await updateWeeklyItem(h.a, milk, { name: "breads", amount: "", aisle: "other" })).toBe("breads is already on your weekly shop");
    expect(await updateWeeklyItem(h.a, milk, { name: " ", amount: "", aisle: "other" })).toBe("Give it a name");
    expect(await updateWeeklyItem(h.a, milk, { name: "Milk", amount: "", aisle: "garden" as never })).toEqual(expect.any(String));
    expect(await updateWeeklyItem(h.a, "not-an-id", { name: "Milk", amount: "", aisle: "other" })).toMatch("no longer");
    expect(await names()).toEqual(["Bread", "Oat milk"]);
  });

  it("removes an item and puts it back as it was", async () => {
    await addWeeklyItems(h.a, "Milk");
    const id = await idOf("Milk");
    expect(await removeWeeklyItem(h.a, id)).toBe(true);
    expect(await removeWeeklyItem(h.a, id)).toBe(false);
    const item = { name: "Milk", amount: "4 pints", aisle: "chilled" } as const;
    expect(await restoreWeeklyItem(h.a, item)).toBe(true);
    expect(await restoreWeeklyItem(h.a, item)).toBe(true);
    expect(await listWeeklyItems(h.a)).toEqual([expect.objectContaining(item)]);
  });

  it("goes with the household", async () => {
    await addWeeklyItems(h.a, "Milk");
    await setWeeklySkip(h.a, plan, await idOf("Milk"), true);
    await deleteHousehold(h.a, "Household A");
    expect(await mocks.db.select().from(weeklyItems)).toEqual([]);
    expect(await mocks.db.select().from(weeklySkips)).toEqual([]);
  });
});

describe("on a plan's list", () => {
  it("is there without any meals, once however long the plan is, and its ticks are the plan's own", async () => {
    await addWeeklyItems(h.a, "Milk");
    const long = await createPlan(h.a, { ...week, startDate: "2026-10-19", days: 14 });
    const [milk] = await onList();
    expect(await setShoppingTick(h.a, plan, milk.key, milk.amounts, true)).toBe(true);
    expect((await onList()).map((i) => [i.name, i.ticked])).toEqual([["Milk", true]]);
    expect((await onList(long)).map((i) => [i.name, i.ticked])).toEqual([["Milk", false]]);
  });

  it("can be left out of one plan and put back; a copy has everything", async () => {
    await addWeeklyItems(h.a, "Milk\nJuice");
    const juice = await idOf("Juice");
    expect(await setWeeklySkip(h.a, plan, juice, true)).toBe(true);
    expect(await setWeeklySkip(h.aMember, plan, juice, true)).toBe(true);
    expect((await onList()).map((i) => i.name)).toEqual(["Milk"]);
    expect((await getShoppingList(h.a, plan))!.leftOut).toEqual([expect.objectContaining({ id: juice, name: "Juice" })]);
    const copy = (await copyPlan(h.a, plan, { ...week, startDate: "2026-10-19" }))!;
    expect(await onList(copy)).toHaveLength(2);
    expect(await setWeeklySkip(h.a, plan, juice, false)).toBe(true);
    expect(await onList()).toHaveLength(2);
    await setWeeklySkip(h.a, plan, juice, true);
    await deletePlan(h.a, plan);
    expect(await mocks.db.select().from(weeklySkips)).toEqual([]);
  });

  it("is suggested until there is one, or the person says no", async () => {
    const offered = async (ctx: typeof h.a) => (await getShoppingList(ctx, plan))!.offerWeekly;
    expect(await offered(h.a)).toBe(true);
    await hideWeeklyPrompt(h.a);
    expect(await offered(h.a)).toBe(false);
    expect(await offered(h.aMember)).toBe(true);
    await addWeeklyItems(h.a, "Milk");
    expect(await offered(h.aMember)).toBe(false);
  });
});

describe("another household", () => {
  it("can't read, change, remove or leave out an item, or hide someone else's card", async () => {
    await addWeeklyItems(h.a, "Milk");
    const milk = await idOf("Milk");
    const theirPlan = await createPlan(h.b, week);
    expect(await listWeeklyItems(h.b)).toEqual([]);
    expect(await hasWeeklyShop(h.b)).toBe(false);
    expect((await getShoppingList(h.b, theirPlan))!.sections).toEqual([]);
    expect(await updateWeeklyItem(h.b, milk, { name: "Gone", amount: "", aisle: "other" })).toMatch("no longer");
    expect(await removeWeeklyItem(h.b, milk)).toBe(false);
    // Their plan with our item, our plan with our item, and our plan with theirs.
    expect(await setWeeklySkip(h.b, theirPlan, milk, true)).toBe(false);
    expect(await setWeeklySkip(h.b, plan, milk, true)).toBe(false);
    await addWeeklyItems(h.b, "Milk");
    expect(await setWeeklySkip(h.b, plan, await idOf("Milk", h.b), true)).toBe(false);
    await setWeeklySkip(h.a, plan, milk, true);
    expect(await setWeeklySkip(h.b, plan, milk, false)).toBe(false);
    await hideWeeklyPrompt(h.b);
    expect(await mocks.db.select().from(weeklySkips)).toEqual([{ planId: plan, itemId: milk }]);
    expect(await listWeeklyItems(h.a)).toEqual([expect.objectContaining({ id: milk, name: "Milk" })]);
  });
});
