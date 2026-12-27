import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callerForAppToken, createAppCode, exchangeAppCode, listConnections, refreshAppTokens, removeConnection, saveRecipe, type HouseholdContext } from "@/data";
import { MAX_CONNECTED_APPS } from "@/data/connected-apps";
import { leaveHousehold } from "@/data/households";
import { twoHouseholds, type TwoHouseholds } from "@/data/test-fixtures";
import type { Db } from "@/db";
import { connectedAppCodes, connectedApps } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { GET as protectedResource } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";
import { GET as authorizationServer } from "@/app/.well-known/oauth-authorization-server/route";
import { POST as registerRoute } from "@/app/oauth/register/route";
import { POST as tokenRoute } from "@/app/oauth/token/route";
import { scopesFor } from "../scopes";
import { callTool, listTools, post, send } from "../test-client";
import { readAuthorizeRequest } from "./authorize";

// Connecting an app by signing in (PP-367), start to finish.

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@/auth", () => ({ requireUser: () => { throw new Error("read the session"); } }));

const pasta = JSON.parse(readFileSync(new URL("../../../examples/lemony-tuna-tomato-caper-pasta.json", import.meta.url), "utf8"));
const ORIGIN = "https://recipes.example";
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const MINUTE = 60_000;
const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE);

let h: TwoHouseholds;
beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  await saveRecipe(h.a, pasta);
});

const request = (path: string, body?: BodyInit) => new Request(`${ORIGIN}${path}`, { method: body === undefined ? "GET" : "POST", body, headers: { host: "recipes.example" } });
const token = async (fields: Record<string, string>) => {
  const response = await tokenRoute(request("/oauth/token", new URLSearchParams(fields)));
  return { status: response.status, body: (await response.json()) as Record<string, string> };
};
const register = async () =>
  ((await (await registerRoute(request("/oauth/register", JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE] })))).json()) as { client_id: string }).client_id;
const params = (client_id: string, over: Record<string, string | undefined> = {}) => ({
  client_id,
  redirect_uri: CLAUDE,
  response_type: "code",
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
  state: "a&b",
  scope: "read recipes:write offline_access",
  resource: `${ORIGIN}/api/mcp`,
  ...over,
});

/** Says yes, as the approval page does, and gives what the app gets back. */
async function approve(clientId: string, ctx: HouseholdContext = h.a, canWrite = false) {
  const asked = readAuthorizeRequest(params(clientId), ORIGIN);
  if (asked.kind !== "ok") throw new Error(asked.kind);
  const code = await createAppCode(ctx, { ...asked, scopes: scopesFor(canWrite && asked.mayWrite) });
  return new URL(asked.allowUrl(code)).searchParams;
}
const swap = (client_id: string, code: string, over: Record<string, string> = {}) =>
  token({ grant_type: "authorization_code", code, client_id, redirect_uri: CLAUDE, code_verifier: VERIFIER, ...over });
async function connect(ctx: HouseholdContext = h.a, canWrite = false) {
  const clientId = await register();
  const { body } = await swap(clientId, (await approve(clientId, ctx, canWrite)).get("code")!);
  return { clientId, access: body.access_token, refreshToken: body.refresh_token, scope: body.scope };
}
const works = async (access: string) => (await send(access, { method: "tools/list" })).status === 200;

describe("connecting an app", () => {
  it("goes from a 401 to reading recipes", async () => {
    const refused = await post("{}", {});
    expect(refused.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
    expect(await (await protectedResource(request("/"))).json()).toMatchObject({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ORIGIN] });
    expect(await (await authorizationServer(request("/"))).json()).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      code_challenge_methods_supported: ["S256"],
    });

    const clientId = await register();
    const back = await approve(clientId);
    expect(back.get("state")).toBe("a&b");
    expect(back.get("iss")).toBe(ORIGIN);
    const { status, body } = await swap(clientId, back.get("code")!);
    expect(status).toBe(200);
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read" });

    expect((await callTool(body.access_token, "list_recipes")).structuredContent).toMatchObject({ total: 1, recipes: [{ id: pasta.id }] });
    expect(await listConnections(h.a)).toEqual([expect.objectContaining({ kind: "app", name: "Claude", canWrite: false, lastUsedAt: expect.any(Date) })]);
  });

  it("only lets it add recipes when the person says so", async () => {
    const [reader, writer] = [await connect(), await connect(h.a, true)];
    expect(reader.scope).toBe("read");
    expect(writer.scope).toBe("read recipes:write");
    expect((await listTools(reader.access)).map((t) => t.name)).not.toContain("add_recipe");
    expect((await listTools(writer.access)).map((t) => t.name)).toContain("add_recipe");
  });

  it("never saves a token or a code", async () => {
    const clientId = await register();
    const code = (await approve(clientId)).get("code")!;
    expect(JSON.stringify(await mocks.db.select().from(connectedAppCodes))).not.toContain(code);
    const { body } = await swap(clientId, code);
    const saved = JSON.stringify(await mocks.db.select().from(connectedApps));
    // Nor either half of the refresh token.
    for (const secret of [body.access_token, body.refresh_token.slice(4, 47), body.refresh_token.slice(47)]) expect(saved).not.toContain(secret);
  });

  it("replaces the same install when it connects again, and keeps others", async () => {
    const first = await connect();
    const { body } = await swap(first.clientId, (await approve(first.clientId)).get("code")!);
    await connect();
    expect(await listConnections(h.a)).toHaveLength(2);
    expect(await works(first.access)).toBe(false);
    expect(await works(body.access_token)).toBe(true);
  });

  it("keeps only so many each", async () => {
    const theirs = await connect(h.aMember);
    for (let made = 0; made < MAX_CONNECTED_APPS + 2; made++) await connect();
    expect(await listConnections(h.a)).toHaveLength(MAX_CONNECTED_APPS);
    expect(await works(theirs.access)).toBe(true);
  }, 30_000);
});

describe("an app's request", () => {
  const read = async (over: Record<string, string | string[] | undefined>) => readAuthorizeRequest({ ...params(await register()), ...over }, ORIGIN);

  it("is refused here when it isn't safe to send anyone back", async () => {
    for (const over of [{ redirect_uri: "https://evil.example/" }, { redirect_uri: [CLAUDE, "https://evil.example/"] }, { client_id: "nonsense" }]) {
      expect(await read(over)).toEqual({ kind: "unsafe" });
    }
  });

  it("is sent back when it asks wrongly", async () => {
    for (const over of [{ code_challenge: undefined }, { code_challenge_method: "plain" }, { resource: "https://evil.example/api/mcp" }, { response_type: "token" }]) {
      const result = await read(over);
      expect(result).toMatchObject({ kind: "invalid", returnUrl: expect.stringMatching(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=.*state=a/) });
    }
  });

  it("can add recipes only if it asked to, or asked for nothing in particular", async () => {
    expect(await read({ scope: "read" })).toMatchObject({ kind: "ok", mayWrite: false, returnsTo: "claude.ai", appName: "Claude" });
    expect(await read({ scope: undefined })).toMatchObject({ mayWrite: true });
    expect(await read({})).toMatchObject({ mayWrite: true });
  });
});

describe("a code", () => {
  it("works once, even for two requests at the same time", async () => {
    const clientId = await register();
    const code = (await approve(clientId)).get("code")!;
    const results = await Promise.all([swap(clientId, code), swap(clientId, code)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 400]);
  });

  it.each([
    ["the wrong verifier", { code_verifier: "w".repeat(50) }],
    ["no verifier", { code_verifier: "" }],
    ["another address", { redirect_uri: "https://claude.com/api/mcp/auth_callback" }],
    ["another app", { client_id: "rpapp_x" }],
  ])("is refused, and used up, with %s", async (_what, over) => {
    const clientId = await register();
    const code = (await approve(clientId)).get("code")!;
    expect(await swap(clientId, code, over)).toEqual({ status: 400, body: { error: "invalid_grant" } });
    expect((await swap(clientId, code)).status).toBe(400);
  });

  it("runs out after 5 minutes", async () => {
    const clientId = await register();
    const code = (await approve(clientId)).get("code")!;
    expect(await exchangeAppCode({ code, clientId, redirectUri: CLAUDE, codeVerifier: VERIFIER, name: "Claude" }, later(6))).toBeNull();
  });
});

describe("staying connected", () => {
  it("swaps a refresh token for new tokens, and the old access token stops", async () => {
    const first = await connect(h.a, true);
    const { status, body } = await token({ grant_type: "refresh_token", refresh_token: first.refreshToken, client_id: first.clientId });
    expect(status).toBe(200);
    expect(body.scope).toBe("read recipes:write");
    expect(await works(first.access)).toBe(false);
    expect(await works(body.access_token)).toBe(true);
  });

  it("copes with an app that retries, or asks twice at once, whichever answer it keeps", async () => {
    for (const kept of [0, 1]) {
      const { clientId, refreshToken } = await connect();
      const answers = await Promise.all([refreshAppTokens({ refreshToken, clientId }), refreshAppTokens({ refreshToken, clientId })]);
      expect(answers).not.toContain(null);
      const next = await refreshAppTokens({ refreshToken: answers[kept]!.refreshToken, clientId }, later(59));
      expect(await callerForAppToken(next!.accessToken, later(60))).toMatchObject({ ctx: h.a });
      // The answer it didn't keep doesn't work as well.
      expect(await refreshAppTokens({ refreshToken: answers[1 - kept]!.refreshToken, clientId }, later(120))).toBeNull();
    }
  });

  it("keeps two parts of an app connected when each keeps its own answer", async () => {
    const { clientId, refreshToken } = await connect();
    const refresh = async (token: string, now?: Date) => (await refreshAppTokens({ refreshToken: token, clientId }, now))!;
    const [a, b] = [await refresh(refreshToken), await refresh(refreshToken)];
    for (const { accessToken } of [a, b]) expect(await callerForAppToken(accessToken)).toMatchObject({ ctx: h.a });

    // One refreshes, which stops the other's access, so it refreshes too.
    const nextA = await refresh(a.refreshToken);
    expect(await callerForAppToken(b.accessToken)).toBeNull();
    const nextB = await refresh(b.refreshToken);
    for (const { accessToken } of [nextA, nextB]) expect(await callerForAppToken(accessToken)).toMatchObject({ ctx: h.a });
    expect(await listConnections(h.a)).toHaveLength(1);

    // Only for a moment: later on, it could have been copied.
    expect(await refreshAppTokens({ refreshToken: b.refreshToken, clientId }, later(3))).toBeNull();
    expect(await listConnections(h.a)).toEqual([]);
  });

  it("disconnects the app when the last refresh token turns up later", async () => {
    const { clientId, refreshToken } = await connect();
    const next = await refreshAppTokens({ refreshToken, clientId });
    expect(await refreshAppTokens({ refreshToken, clientId }, later(10))).toBeNull();
    expect(await callerForAppToken(next!.accessToken)).toBeNull();
    expect(await listConnections(h.a)).toEqual([]);
  });

  it("disconnects the app when a much older one does, however soon after the latest", async () => {
    const { clientId, refreshToken: first } = await connect();
    let latest = first;
    for (let i = 0; i < 3; i++) latest = (await refreshAppTokens({ refreshToken: latest, clientId }))!.refreshToken;
    expect(await refreshAppTokens({ refreshToken: first, clientId })).toBeNull();
    expect(await listConnections(h.a)).toEqual([]);
    expect(await refreshAppTokens({ refreshToken: latest, clientId })).toBeNull();
  });

  it("access runs out after an hour, and the connection after 90 days unused", async () => {
    const { clientId, refreshToken, access } = await connect();
    expect(await callerForAppToken(access, later(59))).not.toBeNull();
    expect(await callerForAppToken(access, later(61))).toBeNull();
    expect(await listConnections(h.a)).toHaveLength(1);
    expect(await refreshAppTokens({ refreshToken, clientId }, later(91 * 24 * 60))).toBeNull();
  });

  it("deletes connections that ran out when anyone connects an app, and no others", async () => {
    await connect(h.b);
    await mocks.db.update(connectedApps).set({ expiresAt: later(-1) });
    await connect(h.aMember);
    await approve(await register());
    expect((await mocks.db.select().from(connectedApps)).map((app) => app.householdId)).toEqual([h.aMember.householdId]);
  });

  it("refuses a refresh token from another app, without disconnecting the right one", async () => {
    const { refreshToken, access } = await connect();
    expect((await token({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: await register() })).status).toBe(400);
    expect(await works(access)).toBe(true);
  });

  it("says to try later, not to give up, when something here fails", async () => {
    const { clientId, refreshToken } = await connect();
    const db = mocks.db;
    mocks.db = { update: () => { throw new Error("params: secret"); } } as unknown as Db;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await token({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId })).toEqual({ status: 503, body: { error: "temporarily_unavailable" } });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
    log.mockRestore();
    mocks.db = db;
  });
});

describe("whose connection it is", () => {
  it("only its owner sees or removes it, and it stops at once", async () => {
    const { access, clientId, refreshToken } = await connect();
    const [{ id }] = await listConnections(h.a);
    for (const other of [h.aMember, h.b]) {
      expect(await listConnections(other)).toEqual([]);
      expect(await removeConnection(other, id)).toBe(false);
    }
    expect(await works(access)).toBe(true);
    expect(await removeConnection(h.a, id)).toBe(true);
    expect(await works(access)).toBe(false);
    expect(await refreshAppTokens({ refreshToken, clientId })).toBeNull();
  });

  it("reads only its owner's household", async () => {
    const { access } = await connect(h.b);
    expect((await callTool(access, "list_recipes")).structuredContent).toEqual({ total: 0, recipes: [] });
    expect((await callTool(access, "get_recipe", { id: pasta.id })).isError).toBe(true);
  });

  it("ends, with any code not used yet, when its owner leaves the household", async () => {
    const { access, clientId, refreshToken } = await connect(h.aMember);
    const code = (await approve(clientId, h.aMember)).get("code")!;
    await leaveHousehold(h.aMember);
    expect(await works(access)).toBe(false);
    expect(await refreshAppTokens({ refreshToken, clientId })).toBeNull();
    expect((await swap(clientId, code)).status).toBe(400);
  });
});

it("refuses other kinds of grant, apps we don't know and bodies that are too big", async () => {
  expect((await token({ grant_type: "password" })).body).toEqual({ error: "unsupported_grant_type" });
  for (const body of [JSON.stringify({ redirect_uris: ["https://evil.example/"] }), "not json", JSON.stringify({ redirect_uris: [CLAUDE], x: "x".repeat(20_000) })]) {
    expect((await registerRoute(request("/oauth/register", body))).status).toBe(400);
  }
});
