import { boolean, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Aisle, Amounts } from "@/plans/shopping";
import { households } from "./households";
import { mealPlans } from "./plans";

// What's ticked on a plan's shopping list (PP-187, designs/shopping.html).
// The list itself is never stored: it's worked out from the plan's recipes.
// `key` is the item's section and plain name (src/plans/shopping.ts), and
// `amounts` how much was needed when it was ticked, so that needing more
// unticks it. A tick for something no longer on the list does nothing, and
// counts again if it comes back (Undo after removing a meal).
export const shoppingTicks = pgTable(
  "shopping_ticks",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => mealPlans.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    amounts: jsonb("amounts").$type<Amounts>().notNull(),
    /** The weekly shop was on the line when it was ticked, so the tick covers it (PP-381). */
    weekly: boolean("weekly").notNull().default(false),
    tickedAt: timestamp("ticked_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (tick) => [primaryKey({ columns: [tick.planId, tick.key] })],
);

// The weekly shop (PP-381, designs/shopping.html H to O): what a household
// buys every week, on every plan's shopping list. `plainName` is the name
// without capitals, plurals and so on, so the same thing is only there once.
export const weeklyItems = pgTable(
  "weekly_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    plainName: text("plain_name").notNull(),
    /** In the household's own words ("4 pints"), or "". */
    amount: text("amount").notNull().default(""),
    aisle: text("aisle").$type<Aisle>().notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (item) => [uniqueIndex("weekly_items_one_per_name").on(item.householdId, item.plainName)],
);

// Weekly items left out of one plan's list ("Leave out this time").
export const weeklySkips = pgTable(
  "weekly_skips",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => mealPlans.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => weeklyItems.id, { onDelete: "cascade" }),
  },
  (skip) => [primaryKey({ columns: [skip.planId, skip.itemId] })],
);
