import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Secrets for connected AI apps (PP-361): 32 random bytes after a prefix that
// says what they are, so a leaked one can be spotted. Only hashSecret of one
// is ever stored.

/** An access key, an app's access token and one-time code, and leave to send one photo. */
export type SecretPrefix = "rp_" | "rpa_" | "rpc_" | "rpu_";

const PART = /^[A-Za-z0-9_-]{43}$/;

export const randomPart = (): string => randomBytes(32).toString("base64url");

export const newSecret = (prefix: SecretPrefix): string => prefix + randomPart();

export const isSecret = (prefix: SecretPrefix, value: string): boolean =>
  value.startsWith(prefix) && PART.test(value.slice(prefix.length));

/** SHA-256 is enough: there's nothing to guess in 32 random bytes. */
export const hashSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");

// A refresh token is two random parts: one that stays the same for as long as
// the app is connected, and one that changes each time it's used. The first
// is how an old token is recognised however long ago it was replaced.
const REFRESH = /^rpr_([A-Za-z0-9_-]{43})([A-Za-z0-9_-]{43})$/;

export const newRefreshToken = (family = randomPart()): string => `rpr_${family}${randomPart()}`;

/** The part that stays the same, or null when it isn't a refresh token. */
export const refreshFamily = (token: string): string | null => REFRESH.exec(token)?.[1] ?? null;
