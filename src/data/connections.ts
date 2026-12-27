import "server-only";
import { listAccessKeys, removeAccessKey } from "./access-keys";
import { listConnectedApps, removeConnectedApp } from "./connected-apps";
import type { HouseholdContext } from "./context";

// Everything connected to the household by one person: apps they signed in
// from and keys they made. Only ever their own.

export type Connection = {
  id: string;
  kind: "app" | "key";
  name: string;
  canWrite: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
  /** Keys only: the last 4 characters, and when it stops working. */
  keyHint?: string;
  expiresAt?: Date;
};

/** The person's connections, newest first, expired keys included. */
export async function listConnections(ctx: HouseholdContext): Promise<Connection[]> {
  const [keys, apps] = await Promise.all([listAccessKeys(ctx), listConnectedApps(ctx)]);
  return [...keys.map((key) => ({ ...key, kind: "key" as const })), ...apps.map((app) => ({ ...app, kind: "app" as const }))]
    .map(({ scopes, ...connection }) => ({ ...connection, canWrite: scopes.includes("recipes:write") }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Removes one of the person's connections; it stops working at once. False when there's no such one of theirs. */
export async function removeConnection(ctx: HouseholdContext, id: string): Promise<boolean> {
  return (await removeAccessKey(ctx, id)) || (await removeConnectedApp(ctx, id));
}
