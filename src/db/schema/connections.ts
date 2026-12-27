import { foreignKey, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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
    /** 1 to 5, each used once per person, so the database holds everyone to five keys. */
    slot: integer("slot").notNull(),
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
    uniqueIndex("access_keys_slot").on(key.householdId, key.userId, key.slot),
  ],
);

/** AI apps people let in by signing in from the app (PP-367). Removing one deletes its row. */
export const connectedApps = pgTable(
  "connected_apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    userId: text("user_id").notNull(),
    /** What the app calls itself. Anything can call itself anything. */
    name: text("name").notNull(),
    /** Its registration (src/mcp/oauth/client.ts); it can be long. */
    clientId: text("client_id").notNull(),
    scopes: text("scopes").array().notNull(),
    /** Access tokens that work now: one, or a few when the app retried. */
    accessHashes: text("access_hashes").array().notNull(),
    accessExpiresAt: timestamp("access_expires_at", { mode: "date", withTimezone: true }).notNull(),
    /** The part of the refresh token that stays the same, so any old one is recognised. */
    familyHash: text("family_hash").notNull(),
    /** Refresh tokens that work now, one for each of those. */
    refreshHashes: text("refresh_hashes").array().notNull(),
    /** The ones those replaced, which may be retried for a moment. */
    previousRefreshHashes: text("previous_refresh_hashes").array().notNull().default([]),
    refreshedAt: timestamp("refreshed_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { mode: "date", withTimezone: true }),
    /** Moves on each time it's refreshed. */
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (app) => [
    foreignKey({
      name: "connected_apps_member_fk",
      columns: [app.householdId, app.userId],
      foreignColumns: [householdMembers.householdId, householdMembers.userId],
    }).onDelete("cascade"),
    index("connected_apps_access_hashes").using("gin", app.accessHashes),
    uniqueIndex("connected_apps_family_hash").on(app.familyHash),
    index("connected_apps_member").on(app.householdId, app.userId),
  ],
);

/** Someone said yes, and the app hasn't collected its tokens yet. Works once, for a few minutes. */
export const connectedAppCodes = pgTable(
  "connected_app_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    householdId: uuid("household_id").notNull(),
    userId: text("user_id").notNull(),
    clientId: text("client_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    scopes: text("scopes").array().notNull(),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (code) => [
    foreignKey({
      name: "connected_app_codes_member_fk",
      columns: [code.householdId, code.userId],
      foreignColumns: [householdMembers.householdId, householdMembers.userId],
    }).onDelete("cascade"),
    index("connected_app_codes_member").on(code.householdId, code.userId),
  ],
);
