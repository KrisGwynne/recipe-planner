import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Secrets for connected AI apps (PP-361): 32 random bytes after a prefix that
// says what they are, so a leaked one can be spotted. Only hashSecret of one
// is ever stored.

/** An access key. */
export type SecretPrefix = "rp_";

const PART = /^[A-Za-z0-9_-]{43}$/;

export const randomPart = (): string => randomBytes(32).toString("base64url");

export const newSecret = (prefix: SecretPrefix): string => prefix + randomPart();

export const isSecret = (prefix: SecretPrefix, value: string): boolean =>
  value.startsWith(prefix) && PART.test(value.slice(prefix.length));

/** SHA-256 is enough: there's nothing to guess in 32 random bytes. */
export const hashSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");
