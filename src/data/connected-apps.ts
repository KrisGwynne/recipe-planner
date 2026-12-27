import "server-only";
import { createHash } from "node:crypto";
import { and, arrayContains, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { connectedAppCodes, connectedApps, householdMembers } from "@/db/schema";
import { knownScopes, type Scope } from "@/mcp/scopes";
import type { Caller } from "./access-keys";
import { contextFor, type HouseholdContext } from "./context";
import { hashSecret, isSecret, newRefreshToken, newSecret, refreshFamily } from "./secrets";

// AI apps connected by signing in (PP-367). Someone says yes (createAppCode),
// the app swaps the code once for tokens (exchangeAppCode), uses the access
// token (callerForAppToken) and swaps the refresh token for new ones now and
// then (refreshAppTokens).

const MINUTE = 60 * 1000;
const CODE_LASTS_MS = 5 * MINUTE;
export const ACCESS_LASTS_MS = 60 * MINUTE;
/** An app nobody uses for this long is disconnected. */
const CONNECTION_LASTS_MS = 90 * 24 * 60 * MINUTE;
/** An app that didn't hear back, or asked twice at once, may use its last refresh token again this soon. */
const RETRY_WITHIN_MS = 2 * MINUTE;
const MAX_RETRIES = 5;
const LAST_USED_EVERY_MS = 5 * MINUTE;
export const MAX_CONNECTED_APPS = 20;

const after = (now: Date, ms: number) => new Date(now.getTime() + ms);
const mine = (ctx: HouseholdContext) => and(eq(connectedApps.userId, ctx.userId), eq(connectedApps.householdId, ctx.householdId));

export type AppTokens = { accessToken: string; refreshToken: string; scopes: Scope[] };

/** Records that the person said yes, and gives the code to send the app back with. */
export async function createAppCode(
  ctx: HouseholdContext,
  request: { clientId: string; redirectUri: string; codeChallenge: string; scopes: readonly Scope[] },
  now = new Date(),
): Promise<string> {
  const db = getDb();
  const code = newSecret("rpc_");
  await db.delete(connectedAppCodes).where(lt(connectedAppCodes.expiresAt, now));
  // Apps that ran out aren't listed, so nobody could remove them by hand.
  await db.delete(connectedApps).where(lt(connectedApps.expiresAt, now));
  await db.insert(connectedAppCodes).values({
    ...request,
    scopes: [...request.scopes],
    householdId: ctx.householdId,
    userId: ctx.userId,
    codeHash: hashSecret(code),
    expiresAt: after(now, CODE_LASTS_MS),
  });
  return code;
}

/**
 * Swaps a code for tokens. Null when anything about it is wrong; the code is
 * used up either way. `name` is what the app calls itself.
 */
export async function exchangeAppCode(
  { code, clientId, redirectUri, codeVerifier, name }: { code: string; clientId: string; redirectUri: string; codeVerifier: string; name: string },
  now = new Date(),
): Promise<AppTokens | null> {
  if (!isSecret("rpc_", code)) return null;
  const db = getDb();
  // Deleting it is what makes it work once, even with two requests at the same time.
  const [approved] = await db.delete(connectedAppCodes).where(eq(connectedAppCodes.codeHash, hashSecret(code))).returning();
  if (!approved || approved.expiresAt <= now) return null;
  if (approved.clientId !== clientId || approved.redirectUri !== redirectUri) return null;
  if (createHash("sha256").update(codeVerifier).digest("base64url") !== approved.codeChallenge) return null;

  const { userId, householdId, scopes } = approved;
  const accessToken = newSecret("rpa_");
  const refreshToken = newRefreshToken();
  const theirs = and(eq(connectedApps.userId, userId), eq(connectedApps.householdId, householdId));
  // The same install connecting again replaces what it had.
  await db.delete(connectedApps).where(and(theirs, eq(connectedApps.clientId, clientId)));
  await db.insert(connectedApps).values({
    householdId,
    userId,
    name,
    clientId,
    scopes,
    accessHashes: [hashSecret(accessToken)],
    ...lasts(now),
    familyHash: hashSecret(refreshFamily(refreshToken)!),
    refreshHashes: [hashSecret(refreshToken)],
    refreshedAt: now,
    createdAt: now,
  });
  // The ones used longest ago make way.
  const extra = db
    .select({ id: connectedApps.id })
    .from(connectedApps)
    .where(theirs)
    .orderBy(desc(connectedApps.refreshedAt))
    .offset(MAX_CONNECTED_APPS);
  await db.delete(connectedApps).where(inArray(connectedApps.id, extra));
  return { accessToken, refreshToken, scopes: knownScopes(scopes) };
}

const lasts = (now: Date) => ({
  accessExpiresAt: after(now, ACCESS_LASTS_MS),
  expiresAt: after(now, CONNECTION_LASTS_MS),
});

/**
 * Swaps a refresh token for new tokens. Each works once, except that one can
 * be retried straight away. Any other old one means it was copied, so the app
 * is disconnected altogether. Each step is one statement, so requests at the
 * same moment can't confuse it.
 */
export async function refreshAppTokens(
  { refreshToken: given, clientId }: { refreshToken: string; clientId: string },
  now = new Date(),
): Promise<AppTokens | null> {
  const family = refreshFamily(given);
  if (!family) return null;
  const db = getDb();
  const hash = hashSecret(given);
  const app = and(eq(connectedApps.familyHash, hashSecret(family)), eq(connectedApps.clientId, clientId));
  const connected = and(app, gt(connectedApps.expiresAt, now));

  const accessToken = newSecret("rpa_");
  const refreshToken = newRefreshToken(family);
  const tokens = (scopes: string[]): AppTokens => ({ accessToken, refreshToken, scopes: knownScopes(scopes) });

  const [swapped] = await db
    .update(connectedApps)
    .set({
      accessHashes: [hashSecret(accessToken)],
      refreshHashes: [hashSecret(refreshToken)],
      previousRefreshHashes: sql`${connectedApps.refreshHashes}`,
      refreshedAt: now,
      ...lasts(now),
    })
    .where(and(connected, sql`${hash} = any(${connectedApps.refreshHashes})`))
    .returning({ scopes: connectedApps.scopes });
  if (swapped) return tokens(swapped.scopes);

  // Every answer's tokens work until one of them is swapped. Two parts of an
  // app may each keep their own, so for a moment after that the others can
  // still be swapped too.
  const retrying = and(sql`${hash} = any(${connectedApps.previousRefreshHashes})`, gt(connectedApps.refreshedAt, after(now, -RETRY_WITHIN_MS)));
  const [retried] = await db
    .update(connectedApps)
    .set({
      ...lasts(now),
      accessHashes: sql`array_append(${connectedApps.accessHashes}, ${hashSecret(accessToken)})`,
      refreshHashes: sql`array_append(${connectedApps.refreshHashes}, ${hashSecret(refreshToken)})`,
    })
    .where(and(connected, retrying, lt(sql`cardinality(${connectedApps.refreshHashes})`, MAX_RETRIES)))
    .returning({ scopes: connectedApps.scopes });
  if (retried) return tokens(retried.scopes);

  await db.delete(connectedApps).where(and(app, sql`(${retrying}) is not true`));
  return null;
}

/** Who an app's access token is for and what it may do, or null. As for keys, the household comes from the membership. */
export async function callerForAppToken(token: string, now = new Date()): Promise<Caller | null> {
  if (!isSecret("rpa_", token)) return null;
  const db = getDb();
  const [found] = await db
    .select({
      id: connectedApps.id,
      scopes: connectedApps.scopes,
      userId: householdMembers.userId,
      householdId: householdMembers.householdId,
      role: householdMembers.role,
    })
    .from(connectedApps)
    .innerJoin(
      householdMembers,
      and(eq(householdMembers.userId, connectedApps.userId), eq(householdMembers.householdId, connectedApps.householdId)),
    )
    .where(and(arrayContains(connectedApps.accessHashes, [hashSecret(token)]), gt(connectedApps.accessExpiresAt, now)));
  if (!found) return null;

  await db
    .update(connectedApps)
    .set({ lastUsedAt: now })
    .where(
      and(eq(connectedApps.id, found.id), or(isNull(connectedApps.lastUsedAt), lt(connectedApps.lastUsedAt, after(now, -LAST_USED_EVERY_MS)))),
    );
  return { ctx: contextFor(found), scopes: knownScopes(found.scopes) };
}

/** The person's own connected apps, newest first. Never the hashes. */
export async function listConnectedApps(ctx: HouseholdContext, now = new Date()) {
  return getDb()
    .select({
      id: connectedApps.id,
      name: connectedApps.name,
      scopes: connectedApps.scopes,
      createdAt: connectedApps.createdAt,
      lastUsedAt: connectedApps.lastUsedAt,
    })
    .from(connectedApps)
    .where(and(mine(ctx), gt(connectedApps.expiresAt, now)))
    .orderBy(desc(connectedApps.createdAt));
}

/** Disconnects one of the person's own apps at once. False when there's no such app of theirs. */
export async function removeConnectedApp(ctx: HouseholdContext, id: string): Promise<boolean> {
  if (!z.uuid().safeParse(id).success) return false;
  const removed = await getDb()
    .delete(connectedApps)
    .where(and(eq(connectedApps.id, id), mine(ctx)))
    .returning({ id: connectedApps.id });
  return removed.length > 0;
}
