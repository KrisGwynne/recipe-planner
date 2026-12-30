import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { householdMembers, weeklyItems } from "@/db/schema";
import {
  MAX_ITEMS,
  MAX_NAME,
  MAX_PASTE,
  guessAisle,
  parseItems,
  weeklyItemInput,
  weeklyPlainName,
  type WeeklyItem,
  type WeeklyItemInput,
} from "@/plans/weekly-shop";
import type { HouseholdContext } from "./context";
import { isUniqueViolation } from "./errors";
import { rows, uuid } from "./plan-sql";

// The household's weekly shop (PP-381, designs/shopping.html H to O), which
// anyone in it can change. Item and plan ids from the client are only looked
// up within ctx.householdId.

export async function listWeeklyItems(ctx: HouseholdContext): Promise<WeeklyItem[]> {
  return getDb()
    .select({ id: weeklyItems.id, name: weeklyItems.name, amount: weeklyItems.amount, aisle: weeklyItems.aisle })
    .from(weeklyItems)
    .where(eq(weeklyItems.householdId, ctx.householdId))
    .orderBy(weeklyItems.createdAt, weeklyItems.name);
}

export async function hasWeeklyShop(ctx: HouseholdContext): Promise<boolean> {
  const found = await getDb().select({ id: weeklyItems.id }).from(weeklyItems).where(eq(weeklyItems.householdId, ctx.householdId)).limit(1);
  return found.length > 0;
}

export type AddedWeekly = { added: number; already: number } | { error: string };

/** Adds an item or a pasted list, one on each line, guessing each one's section. Anything already there is skipped. */
export async function addWeeklyItems(ctx: HouseholdContext, text: string): Promise<AddedWeekly> {
  if (typeof text !== "string" || text.length > MAX_PASTE) return { error: "That list is too long. Add it in parts." };
  const names = parseItems(text);
  if (names.length === 0) return { error: "Type at least one item" };
  const long = names.find((name) => name.length > MAX_NAME);
  if (long) return { error: `“${long.slice(0, 30)}…” is too long. Put each item on its own line.` };
  const existing = new Set((await listWeeklyItems(ctx)).map((item) => weeklyPlainName(item.name)));
  const fresh = names.filter((name) => !existing.has(weeklyPlainName(name)));
  if (existing.size + fresh.length > MAX_ITEMS) return { error: `A weekly shop can have up to ${MAX_ITEMS} items` };
  if (fresh.length === 0) return { added: 0, already: names.length };
  const added = await getDb()
    .insert(weeklyItems)
    .values(fresh.map((name) => ({ householdId: ctx.householdId, name, plainName: weeklyPlainName(name), aisle: guessAisle(name) })))
    // Someone else in the household added it a moment ago.
    .onConflictDoNothing({ target: [weeklyItems.householdId, weeklyItems.plainName] })
    .returning({ id: weeklyItems.id });
  return { added: added.length, already: names.length - added.length };
}

/** Puts back an item that was just removed, as it was (Undo). True if it's on the weekly shop now, even if someone else added it first. */
export async function restoreWeeklyItem(ctx: HouseholdContext, input: WeeklyItemInput): Promise<boolean> {
  const parsed = weeklyItemInput.safeParse(input);
  if (!parsed.success) return false;
  const count = await getDb().$count(weeklyItems, eq(weeklyItems.householdId, ctx.householdId));
  if (count >= MAX_ITEMS) return false;
  await getDb()
    .insert(weeklyItems)
    .values({ ...parsed.data, householdId: ctx.householdId, plainName: weeklyPlainName(parsed.data.name) })
    .onConflictDoNothing({ target: [weeklyItems.householdId, weeklyItems.plainName] });
  return true;
}

/** Changes an item. Null once saved, or what's wrong. */
export async function updateWeeklyItem(ctx: HouseholdContext, id: string, input: WeeklyItemInput): Promise<string | null> {
  const gone = "That's no longer on your weekly shop";
  if (!uuid.safeParse(id).success) return gone;
  const parsed = weeklyItemInput.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0].message;
  try {
    const updated = await getDb()
      .update(weeklyItems)
      .set({ ...parsed.data, plainName: weeklyPlainName(parsed.data.name) })
      .where(and(eq(weeklyItems.householdId, ctx.householdId), eq(weeklyItems.id, id)))
      .returning({ id: weeklyItems.id });
    return updated.length > 0 ? null : gone;
  } catch (error) {
    if (isUniqueViolation(error)) return `${parsed.data.name} is already on your weekly shop`;
    throw error;
  }
}

/** Takes an item off. False if the household has no such item. */
export async function removeWeeklyItem(ctx: HouseholdContext, id: string): Promise<boolean> {
  if (!uuid.safeParse(id).success) return false;
  const removed = await getDb()
    .delete(weeklyItems)
    .where(and(eq(weeklyItems.householdId, ctx.householdId), eq(weeklyItems.id, id)))
    .returning({ id: weeklyItems.id });
  return removed.length > 0;
}

/** Leaves an item out of one plan's list, or puts it back. True once that's how it is; false if the plan or item isn't the household's. */
export async function setWeeklySkip(ctx: HouseholdContext, planId: string, itemId: string, skip: boolean): Promise<boolean> {
  if (!uuid.safeParse(planId).success || !uuid.safeParse(itemId).success) return false;
  const pair = sql`
    select p.id as plan_id, i.id as item_id from meal_plans p join weekly_items i on i.household_id = p.household_id
    where p.id = ${planId} and i.id = ${itemId} and p.household_id = ${ctx.householdId}
  `;
  const change = skip
    ? sql`insert into weekly_skips (plan_id, item_id) select plan_id, item_id from pair on conflict do nothing`
    : sql`delete from weekly_skips s using pair where s.plan_id = pair.plan_id and s.item_id = pair.item_id`;
  const result = await getDb().execute(sql`with pair as (${pair}), changed as (${change}) select plan_id from pair`);
  return rows(result).length > 0;
}

/** Stops suggesting a weekly shop to this person. */
export async function hideWeeklyPrompt(ctx: HouseholdContext): Promise<void> {
  await getDb()
    .update(householdMembers)
    .set({ weeklyPromptHidden: true })
    .where(and(eq(householdMembers.householdId, ctx.householdId), eq(householdMembers.userId, ctx.userId)));
}
