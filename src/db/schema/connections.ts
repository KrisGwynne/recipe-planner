import { foreignKey, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { householdMembers } from "./households";

// What connects someone's AI app to their household (PP-361). Only hashes are
// kept, so nothing that lets an app in can be read back out of here.
//
// A connection belongs to a membership, not just a person: the foreign key is
// to household_members, so leaving the household, being removed from it,
// deleting it or deleting the account all end the connection in the same
// statement, whatever code did it.

/** Keys people paste into apps that can't sign in (PP-363). Removing one deletes its row. */
export const accessKeys = pgTable(
  "access_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    userId: text("user_id").notNull(),
    /** What its owner called it, e.g. "Claude". */
    name: text("name").notNull(),
    /** SHA-256 of the whole key, in hex. */
    keyHash: text("key_hash").notNull(),
    /** Its last 4 characters, to tell two apart. */
    keyHint: text("key_hint").notNull(),
    /** What it may do (src/mcp/scopes.ts). */
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    /** To within a few minutes. */
    lastUsedAt: timestamp("last_used_at", { mode: "date", withTimezone: true }),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (key) => [
    foreignKey({
      name: "access_keys_member_fk",
      columns: [key.householdId, key.userId],
      foreignColumns: [householdMembers.householdId, householdMembers.userId],
    }).onDelete("cascade"),
    uniqueIndex("access_keys_hash").on(key.keyHash),
    index("access_keys_member").on(key.householdId, key.userId),
  ],
);
