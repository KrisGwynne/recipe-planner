import { jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Amounts } from "@/plans/shopping";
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
    tickedAt: timestamp("ticked_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (tick) => [primaryKey({ columns: [tick.planId, tick.key] })],
);
