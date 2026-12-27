import { beforeEach, describe, expect, it, vi } from "vitest";
import { createKeyAction, removeConnectionAction } from "@/app/(app)/household/connect-ai/actions";
import { approveAppAction } from "@/app/oauth/authorize/actions";
import { callerForAccessKey, listConnections, withinRateLimit, type HouseholdContext } from "@/data";
import { twoHouseholds, type TwoHouseholds } from "@/data/test-fixtures";
import type { Db } from "@/db";
import { connectedAppCodes } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { registerClient } from "./oauth/client";

// What the connect and approval pages can do (PP-363, PP-367), as whoever is signed in.

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db, ctx: undefined as unknown as HouseholdContext }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@/data/session", () => ({ requireHousehold: async () => ({ ctx: mocks.ctx }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "recipes.example" }) }));

let h: TwoHouseholds;
beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  mocks.ctx = h.a;
});

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const params = (over: Record<string, string | undefined> = {}) => ({
  client_id: registerClient({ client_name: "Claude", redirect_uris: [CLAUDE] })!.clientId,
  redirect_uri: CLAUDE,
  response_type: "code",
  code_challenge: "c".repeat(43),
  code_challenge_method: "S256",
  ...over,
});
const codes = () => mocks.db.select().from(connectedAppCodes);

describe("createKeyAction", () => {
  it("makes a key for the signed-in person, allowed only what they said", async () => {
    const reader = await createKeyAction({ name: " Script ", canWrite: false });
    const writer = await createKeyAction({ name: "Claude", canWrite: true });
    if (!("key" in reader) || !("key" in writer)) throw new Error("no key");
    expect(await callerForAccessKey(reader.key)).toEqual({ ctx: h.a, scopes: ["read"] });
    expect(await callerForAccessKey(writer.key)).toEqual({ ctx: h.a, scopes: ["read", "recipes:write"] });
    expect((await listConnections(h.a)).map((c) => c.name).sort()).toEqual(["Claude", "Script"]);
  });

  it("says why it can't", async () => {
    expect(await createKeyAction({ name: "  ", canWrite: true })).toEqual({ error: "Say what the key is for" });
    for (let i = 0; i < 5; i++) await createKeyAction({ name: "x", canWrite: true });
    expect(await createKeyAction({ name: "x", canWrite: true })).toEqual({ error: "You can have 5 keys. Remove one to create another." });
    await withinRateLimit("kris", "connect-ai", 14);
    expect(await createKeyAction({ name: "x", canWrite: true })).toEqual({ error: expect.stringContaining("tomorrow") });
  });
});

describe("removeConnectionAction", () => {
  it("removes only the signed-in person's own", async () => {
    await createKeyAction({ name: "x", canWrite: true });
    const [{ id }] = await listConnections(h.a);
    for (const other of [h.aMember, h.b]) {
      mocks.ctx = other;
      await removeConnectionAction(id);
      expect(await listConnections(h.a)).toHaveLength(1);
    }
    mocks.ctx = h.a;
    expect(await removeConnectionAction(id)).toBe(true);
    expect(await listConnections(h.a)).toEqual([]);
    expect(await removeConnectionAction(id)).toBe(true);
  });
});

describe("approveAppAction", () => {
  it("gives the app a code for what the person allowed", async () => {
    const result = await approveAppAction({ params: params(), canWrite: true });
    expect(result).toEqual({ returnUrl: expect.stringMatching(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=rpc_/) });
    expect(await codes()).toMatchObject([{ userId: "kris", householdId: h.a.householdId, scopes: ["read", "recipes:write"] }]);
  });

  it("never allows more than the app asked for", async () => {
    await approveAppAction({ params: params({ scope: "read" }), canWrite: true });
    expect(await codes()).toMatchObject([{ scopes: ["read"] }]);
  });

  it.each([
    ["somewhere we don't know", { redirect_uri: "https://evil.example/" }],
    ["no PKCE", { code_challenge: undefined }],
    ["another server's address", { resource: "https://evil.example/api/mcp" }],
  ])("checks the request again: %s", async (_what, over) => {
    expect(await approveAppAction({ params: params(over), canWrite: true })).toEqual({ error: expect.stringContaining("Go back to your AI app") });
    expect(await codes()).toEqual([]);
  });
});
