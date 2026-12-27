import { randomBytes } from "node:crypto";
import { z } from "zod";

// AI apps that ask to connect (PP-367). Registering saves nothing: an app's
// client id *is* its registration, encoded. It isn't signed, because nothing
// in it is trusted: the name is only shown, and where it sends people is
// checked against `isAllowedRedirect` every time.

const MAX_REDIRECTS = 5;
const NAME_MAX = 60;
const PREFIX = "rpapp_";

/** Control characters, and ones that reorder or hide text, which could disguise a name. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const appName = (name: unknown): string =>
  (typeof name === "string" && [...name.replace(HIDDEN, "").trim()].slice(0, NAME_MAX).join("")) || "An AI app";

/**
 * Only apps we know, or one on the person's own device, may get a code.
 * Anywhere else could be someone tricking them into handing over their recipes.
 * Other apps can use a key.
 */
export function isAllowedRedirect(uri: string): boolean {
  if (uri.length > 300 || !URL.canParse(uri)) return false;
  const url = new URL(uri);
  if (url.username || url.password || url.hash) return false;
  if (isOnThisDevice(url)) return true;
  if (url.protocol !== "https:" || url.port) return false;
  if (url.hostname === "claude.ai" || url.hostname === "claude.com") return url.pathname === "/api/mcp/auth_callback";
  return url.hostname === "chatgpt.com" && /^\/connector(\/|_platform_oauth_redirect$)/.test(url.pathname);
}

const isOnThisDevice = (url: URL): boolean =>
  url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

/** For people: "claude.ai", or "an app on this device". */
export function describeRedirect(uri: string): string {
  const url = new URL(uri);
  return isOnThisDevice(url) ? "an app on this device" : url.hostname;
}

/** The same address, except that an app on this device can use another port each time (RFC 8252). */
function sameRedirect(a: string, b: string): boolean {
  if (a === b) return true;
  const [first, second] = [new URL(a), new URL(b)];
  if (!isOnThisDevice(first) || !isOnThisDevice(second)) return false;
  first.port = second.port = "";
  return first.href === second.href;
}

export type OAuthClient = {
  name: string;
  redirectUris: string[];
};

const registrationSchema = z.object({
  client_name: z.unknown().optional(),
  redirect_uris: z.array(z.string().refine(isAllowedRedirect)).min(1).max(MAX_REDIRECTS),
});
const encodedSchema = z.object({ n: z.string(), r: z.array(z.string().refine(isAllowedRedirect)).min(1).max(MAX_REDIRECTS) });

/** Null when it isn't an app we'll let ask. */
export function registerClient(input: unknown): (OAuthClient & { clientId: string }) | null {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) return null;
  const client = { name: appName(parsed.data.client_name), redirectUris: parsed.data.redirect_uris };
  // `i` tells two installs of the same app apart.
  const encoded = JSON.stringify({ n: client.name, r: client.redirectUris, i: randomBytes(6).toString("base64url") });
  return { ...client, clientId: PREFIX + Buffer.from(encoded).toString("base64url") };
}

/** The app a client id describes, checked as if it were registering now. Null when it's not one of ours. */
export function readClient(clientId: string): OAuthClient | null {
  if (!clientId.startsWith(PREFIX) || clientId.length > 4000) return null;
  try {
    const { n, r } = encodedSchema.parse(JSON.parse(Buffer.from(clientId.slice(PREFIX.length), "base64url").toString("utf8")));
    return { name: appName(n), redirectUris: r };
  } catch {
    return null;
  }
}

export const canReturnTo = (client: OAuthClient, uri: string): boolean =>
  isAllowedRedirect(uri) && client.redirectUris.some((registered) => sameRedirect(registered, uri));
