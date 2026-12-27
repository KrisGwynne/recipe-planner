/** What a connected AI app may do (PP-361). Each tool needs one; each connection has a list. */
export const SCOPES = ["read", "recipes:write"] as const;

export type Scope = (typeof SCOPES)[number];

/** Saved scopes that still mean something. An unknown one gives nothing. */
export const knownScopes = (saved: readonly string[]): Scope[] => SCOPES.filter((scope) => saved.includes(scope));

/** The scopes for someone's answer to "Let it add and update recipes". */
export const scopesFor = (canWrite: boolean): Scope[] => (canWrite ? ["read", "recipes:write"] : ["read"]);
