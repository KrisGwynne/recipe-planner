import "server-only";
import { and, desc, eq, gt, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { accessKeys, householdMembers } from "@/db/schema";
import { knownScopes, type Scope } from "@/mcp/scopes";
import { contextFor, type HouseholdContext } from "./context";
import { hashSecret, isSecret, newSecret } from "./secrets";

// Access keys (PP-363): what someone pastes into an AI app that can't sign in.
// Everyone looks after their own: nobody sees or removes another member's,
// owners included.

export const MAX_ACCESS_KEYS = 5;
export const KEY_NAME_MAX = 40;
const LAST_USED_EVERY_MS = 5 * 60 * 1000;

export const accessKeyName = z
  .string()
  .trim()
  .min(1, "Say what the key is for")
  .max(KEY_NAME_MAX, `Use ${KEY_NAME_MAX} characters or fewer`);

/** Who an AI app is acting for, and what it may do. */
export type Caller = { ctx: HouseholdContext; scopes: Scope[] };

const mine = (ctx: HouseholdContext) => and(eq(accessKeys.userId, ctx.userId), eq(accessKeys.householdId, ctx.householdId));

/** Makes a key and returns it, the only time it's ever available, or null when they have as many as they can. */
export async function createAccessKey(
  ctx: HouseholdContext,
  { name, scopes }: { name: string; scopes: readonly Scope[] },
  now = new Date(),
): Promise<string | null> {
  const validName = accessKeyName.parse(name);
  const db = getDb();
  const key = newSecret("rp_");
  const expiresAt = new Date(now);
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);
  // Two requests at once can pick the same slot; the unique index lets one in, and the other tries the next.
  for (let slot = await freeSlot(ctx); slot !== null; slot = await freeSlot(ctx)) {
    const added = await db
      .insert(accessKeys)
      .values({
        householdId: ctx.householdId,
        userId: ctx.userId,
        slot,
        name: validName,
        keyHash: hashSecret(key),
        keyHint: key.slice(-4),
        scopes: [...scopes],
        createdAt: now,
        expiresAt,
      })
      .onConflictDoNothing({ target: [accessKeys.householdId, accessKeys.userId, accessKeys.slot] })
      .returning({ id: accessKeys.id });
    if (added.length > 0) return key;
  }
  return null;
}

/** The first of the person's five slots with no key in it, or null. */
async function freeSlot(ctx: HouseholdContext): Promise<number | null> {
  const used = await getDb().select({ slot: accessKeys.slot }).from(accessKeys).where(mine(ctx));
  for (let slot = 1; slot <= MAX_ACCESS_KEYS; slot++) if (!used.some((key) => key.slot === slot)) return slot;
  return null;
}

/** The person's own keys, newest first, expired ones too. Never the hash. */
export async function listAccessKeys(ctx: HouseholdContext) {
  return getDb()
    .select({
      id: accessKeys.id,
      name: accessKeys.name,
      keyHint: accessKeys.keyHint,
      scopes: accessKeys.scopes,
      createdAt: accessKeys.createdAt,
      lastUsedAt: accessKeys.lastUsedAt,
      expiresAt: accessKeys.expiresAt,
    })
    .from(accessKeys)
    .where(mine(ctx))
    .orderBy(desc(accessKeys.createdAt));
}

/** Removes one of the person's own keys; it stops working at once. False when there's no such key of theirs. */
export async function removeAccessKey(ctx: HouseholdContext, id: string): Promise<boolean> {
  if (!z.uuid().safeParse(id).success) return false;
  const removed = await getDb()
    .delete(accessKeys)
    .where(and(eq(accessKeys.id, id), mine(ctx)))
    .returning({ id: accessKeys.id });
  return removed.length > 0;
}

/**
 * The only way to use a key: who it's for and what it may do, or null when
 * it's unknown, removed, expired or not a key at all. The household and role
 * are looked up from the membership each time, never kept with the key.
 */
export async function callerForAccessKey(key: string, now = new Date()): Promise<Caller | null> {
  if (!isSecret("rp_", key)) return null;
  const db = getDb();
  const [found] = await db
    .select({
      id: accessKeys.id,
      scopes: accessKeys.scopes,
      userId: householdMembers.userId,
      householdId: householdMembers.householdId,
      role: householdMembers.role,
    })
    .from(accessKeys)
    .innerJoin(
      householdMembers,
      and(eq(householdMembers.userId, accessKeys.userId), eq(householdMembers.householdId, accessKeys.householdId)),
    )
    .where(and(eq(accessKeys.keyHash, hashSecret(key)), gt(accessKeys.expiresAt, now)));
  if (!found) return null;

  // At most every few minutes, not on every call.
  await db
    .update(accessKeys)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(accessKeys.id, found.id),
        or(isNull(accessKeys.lastUsedAt), lt(accessKeys.lastUsedAt, new Date(now.getTime() - LAST_USED_EVERY_MS))),
      ),
    );
  return { ctx: contextFor(found), scopes: knownScopes(found.scopes) };
}
