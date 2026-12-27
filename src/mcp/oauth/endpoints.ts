import "server-only";
import { ACCESS_LASTS_MS, exchangeAppCode, refreshAppTokens, type AppTokens } from "@/data";
import { originFrom } from "@/lib/request-origin";
import { errorKind } from "../define-tool";
import { MCP_PATH, OAUTH_AUTHORIZE_PATH, OAUTH_REGISTER_PATH, OAUTH_TOKEN_PATH } from "../paths";
import { SCOPES } from "../scopes";
import { readClient, registerClient } from "./client";

// What AI apps call to connect (PP-367): two documents that say where
// everything is, registering, and tokens. None needs a session. There's no
// limit on how often: registering touches no database, and tokens look
// nothing up unless they're sent something shaped like one of ours. AI
// companies call from a few shared addresses, so a limit by address would
// stop everyone at once.

/** Far more than any app sends. */
const MAX_BYTES = 16 * 1024;

async function readBody(request: Request): Promise<string> {
  const body = await request.text();
  return Buffer.byteLength(body) > MAX_BYTES ? "" : body;
}

const json = (body: object, status = 200): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** RFC 9728: which server gives out tokens for the MCP server. */
export function protectedResourceMetadata(request: Request): Response {
  const origin = originFrom(request.headers);
  return json({
    resource: `${origin}${MCP_PATH}`,
    resource_name: "Recipe planner",
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ["header"],
    resource_policy_uri: `${origin}/privacy#connect-ai`,
  });
}

/** RFC 8414: what that server can do. */
export function authorizationServerMetadata(request: Request): Response {
  const origin = originFrom(request.headers);
  return json({
    issuer: origin,
    authorization_endpoint: `${origin}${OAUTH_AUTHORIZE_PATH}`,
    token_endpoint: `${origin}${OAUTH_TOKEN_PATH}`,
    registration_endpoint: `${origin}${OAUTH_REGISTER_PATH}`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    // Everyone gets a refresh token; some apps only use one if they can ask for it.
    scopes_supported: [...SCOPES, "offline_access"],
    authorization_response_iss_parameter_supported: true,
  });
}

/** RFC 7591. Saves nothing (see `client.ts`), so there's nothing to fill up. */
export async function handleRegister(request: Request): Promise<Response> {
  const client = registerClient(parseJson(await readBody(request)));
  if (!client) {
    return json(
      { error: "invalid_redirect_uri", error_description: "This app can't sign in here. Make a key in Recipe planner, under Household → Connect your AI, and use that instead." },
      400
    );
  }
  return json(
    {
      client_id: client.clientId,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function handleToken(request: Request): Promise<Response> {
  const form = new URLSearchParams(await readBody(request));
  const value = (name: string) => form.get(name) ?? "";
  const grant = value("grant_type");
  if (grant !== "authorization_code" && grant !== "refresh_token") return json({ error: "unsupported_grant_type" }, 400);

  let tokens: AppTokens | null;
  try {
    tokens = grant === "refresh_token"
      ? await refreshAppTokens({ refreshToken: value("refresh_token"), clientId: value("client_id") })
      : await exchange(value);
  } catch (error) {
    console.error("Giving an AI app tokens failed:", errorKind(error));
    // Not invalid_grant, which would make the app give up on the connection.
    return json({ error: "temporarily_unavailable" }, 503);
  }
  // The same whatever was wrong, so there's nothing to learn from trying.
  if (!tokens) return json({ error: "invalid_grant" }, 400);

  return json({
    access_token: tokens.accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_LASTS_MS / 1000,
    refresh_token: tokens.refreshToken,
    scope: tokens.scopes.join(" "),
  });
}

async function exchange(value: (name: string) => string): Promise<AppTokens | null> {
  const clientId = value("client_id");
  return exchangeAppCode({
    code: value("code"),
    clientId,
    redirectUri: value("redirect_uri"),
    codeVerifier: value("code_verifier"),
    name: readClient(clientId)?.name ?? "An AI app",
  });
}
