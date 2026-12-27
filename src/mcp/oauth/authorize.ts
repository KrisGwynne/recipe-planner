import { MCP_PATH } from "../paths";
import type { Scope } from "../scopes";
import { canReturnTo, describeRedirect, readClient } from "./client";

// Checking an app's request to connect (PP-367). The page and the action that
// says yes both use this, on the same raw values, so nothing the page showed
// is taken on trust.

export type AuthorizeParams = Record<string, string | string[] | undefined>;

export type AuthorizeRequest =
  /** Nowhere safe to send them back to, so they see why here. */
  | { kind: "unsafe" }
  /** The app asked wrongly: send it back to be told. */
  | { kind: "invalid"; returnUrl: string }
  | {
      kind: "ok";
      appName: string;
      clientId: string;
      redirectUri: string;
      /** For people: "claude.ai". */
      returnsTo: string;
      codeChallenge: string;
      /** It asked to add and update recipes, or for everything. */
      mayWrite: boolean;
      cancelUrl: string;
      /** Where to send them with their code. */
      allowUrl: (code: string) => string;
    };

export function readAuthorizeRequest(params: AuthorizeParams, origin: string): AuthorizeRequest {
  // A value given twice is treated as missing, so nobody can disagree about which counts.
  const value = (name: string): string => (typeof params[name] === "string" ? params[name] : "");

  const client = readClient(value("client_id"));
  const redirectUri = value("redirect_uri");
  if (!client || !canReturnTo(client, redirectUri)) return { kind: "unsafe" };

  const back = (result: Record<string, string>): string => {
    const url = new URL(redirectUri);
    for (const [name, each] of Object.entries(result)) url.searchParams.set(name, each);
    if (value("state")) url.searchParams.set("state", value("state"));
    url.searchParams.set("iss", origin);
    return url.href;
  };
  const invalid = (error: string, error_description: string): AuthorizeRequest => ({ kind: "invalid", returnUrl: back({ error, error_description }) });

  if (value("response_type") !== "code") return invalid("unsupported_response_type", "Only response_type=code works here");
  if (value("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(value("code_challenge"))) {
    return invalid("invalid_request", "PKCE with S256 is required");
  }
  if (params.resource !== undefined && value("resource").replace(/\/$/, "") !== `${origin}${MCP_PATH}`) {
    return invalid("invalid_target", `The resource here is ${origin}${MCP_PATH}`);
  }

  const asked = value("scope").split(" ").filter(Boolean);
  return {
    kind: "ok",
    appName: client.name,
    clientId: value("client_id"),
    redirectUri,
    returnsTo: describeRedirect(redirectUri),
    codeChallenge: value("code_challenge"),
    mayWrite: asked.length === 0 || asked.includes("recipes:write" satisfies Scope),
    cancelUrl: back({ error: "access_denied" }),
    allowUrl: (code) => back({ code }),
  };
}
