import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDb } from "@/db";
import { householdMembers, mealPlanEntries, mealPlans, recipes, shoppingTicks, weeklySkips } from "@/db/schema";
import { MAX_KEY, amounts, shoppingList, type Amounts } from "@/plans/shopping";
import type { Recipe } from "@/types/recipe";
import type { HouseholdContext } from "./context";
import { frozenFrom, makesSql, plannedFrom, position, rows, uuid } from "./plan-sql";
import { listWeeklyItems } from "./weekly-shop";

// A plan's shopping list (PP-187, designs/shopping.html), worked out from what
// the plan cooks each time it's read. Only ticks are stored, shared by the
// household. Plan ids from the client are only looked up within
// ctx.householdId.

const tickKey = z.string().min(1).max(MAX_KEY);

/** More ticks than any real list has, so a plan can't be filled with made-up ones. */
const MAX_TICKS = 2000;

/**
 * The household's plan with this id and its shopping list, in sections, or
 * null. `leftOut` are the weekly items left out of this plan, and
 * `offerWeekly` is whether to suggest setting up a weekly shop.
 */
export async function getShoppingList(ctx: HouseholdContext, planId: string) {
  if (!uuid.safeParse(planId).success) return null;
  const db = getDb();
  const [plan] = await db
    .select({ id: mealPlans.id, name: mealPlans.name, startDate: mealPlans.startDate, days: mealPlans.days })
    .from(mealPlans)
    .where(and(eq(mealPlans.householdId, ctx.householdId), eq(mealPlans.id, planId)));
  if (!plan) return null;

  // Aliased for the shared SQL: `c` a cook, `cp` its plan.
  const c = alias(mealPlanEntries, "c");
  const cp = alias(mealPlans, "cp");
  const [cooks, ticks, weekly, skips, [member]] = await Promise.all([
    db
      .select({
        entryId: c.id,
        date: sql<string>`to_char(cp.start_date + c.day_index, 'YYYY-MM-DD')`,
        slot: c.slot,
        makes: sql<number>`${makesSql("c", "recipes")}`,
        planned: sql<number>`(cp.people * c.portions_per_person + ${plannedFrom("c")} + ${frozenFrom("c")})::float8`,
        recipe: {
          slug: recipes.slug,
          name: recipes.name,
          serves: recipes.serves,
          ingredients: sql<Recipe["ingredients"]>`${recipes.data}->'ingredients'`,
        },
      })
      .from(c)
      .innerJoin(cp, eq(cp.id, c.planId))
      .innerJoin(recipes, eq(recipes.id, c.recipeId))
      // Only what's cooked: leftovers and meals from the freezer need nothing bought.
      .where(and(eq(cp.id, plan.id), eq(cp.householdId, ctx.householdId), isNull(c.leftoversOf), isNull(c.fromFreezer)))
      .orderBy(position("c", "cp"), c.createdAt, c.id),
    db
      .select({ key: shoppingTicks.key, amounts: shoppingTicks.amounts, weekly: shoppingTicks.weekly })
      .from(shoppingTicks)
      .where(eq(shoppingTicks.planId, plan.id)),
    listWeeklyItems(ctx),
    db.select({ itemId: weeklySkips.itemId }).from(weeklySkips).where(eq(weeklySkips.planId, plan.id)),
    db
      .select({ hidden: householdMembers.weeklyPromptHidden })
      .from(householdMembers)
      .where(and(eq(householdMembers.householdId, ctx.householdId), eq(householdMembers.userId, ctx.userId))),
  ]);
  const skipped = new Set(skips.map((skip) => skip.itemId));
  return {
    plan,
    sections: shoppingList(
      cooks,
      new Map(ticks.map((tick) => [tick.key, tick.amounts])),
      weekly.filter((item) => !skipped.has(item.id)),
      new Set(ticks.filter((tick) => tick.weekly).map((tick) => tick.key)),
    ),
    leftOut: weekly.filter((item) => skipped.has(item.id)),
    hasWeekly: weekly.length > 0,
    offerWeekly: weekly.length === 0 && !member?.hidden,
  };
}

/**
 * Ticks an item on a plan's list, with the amounts the person saw and whether
 * the weekly shop was on the line, or unticks it with null. True once that's how it is, even if someone else got there
 * first; false if the household has no such plan.
 */
export async function setShoppingTick(ctx: HouseholdContext, planId: string, key: string, ticked: Amounts | null, weekly = false): Promise<boolean> {
  const parsedKey = tickKey.safeParse(key);
  const parsedAmounts = amounts.nullable().safeParse(ticked);
  if (!uuid.safeParse(planId).success || !parsedKey.success || !parsedAmounts.success) return false;
  const plan = sql`select id from meal_plans where id = ${planId} and household_id = ${ctx.householdId}`;
  const result = await getDb().execute(
    parsedAmounts.data === null
      ? sql`
          with plan as (${plan}), unticked as (
            delete from shopping_ticks t using plan where t.plan_id = plan.id and t.key = ${parsedKey.data}
          )
          select id from plan
        `
      : sql`
          insert into shopping_ticks (plan_id, key, amounts, weekly)
          select plan.id, ${parsedKey.data}, ${JSON.stringify(parsedAmounts.data)}::jsonb, ${weekly === true}::boolean from (${plan}) plan
          where (select count(*) from shopping_ticks t where t.plan_id = plan.id) < ${MAX_TICKS}
          on conflict (plan_id, key) do update set amounts = excluded.amounts, weekly = excluded.weekly, ticked_at = now()
          returning plan_id
        `,
  );
  return rows(result).length > 0;
}
