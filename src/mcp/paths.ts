/** Where the MCP server is: the address people paste into their AI app, so it can't change. */
export const MCP_PATH = "/api/mcp";

/** Where an AI app sends a photo, with the one-use secret add_recipe_photo gave it (PP-375). */
export const RECIPE_PHOTO_PATH = "/api/recipe-photo";

/** Signing in from an AI app (PP-367). */
export const OAUTH_AUTHORIZE_PATH = "/oauth/authorize";
export const OAUTH_TOKEN_PATH = "/oauth/token";
export const OAUTH_REGISTER_PATH = "/oauth/register";
export const PROTECTED_RESOURCE_PATH = "/.well-known/oauth-protected-resource";
export const AUTHORIZATION_SERVER_PATH = "/.well-known/oauth-authorization-server";

/**
 * What AI apps call with no session: each checks its own caller, or says
 * nothing private. Exact paths, so nothing added under one is let through by
 * accident (src/auth/routes.ts). Not the authorize page, which needs someone
 * signed in.
 */
const AI_APP_PATHS: readonly string[] = [
  MCP_PATH,
  RECIPE_PHOTO_PATH,
  OAUTH_TOKEN_PATH,
  OAUTH_REGISTER_PATH,
  PROTECTED_RESOURCE_PATH,
  `${PROTECTED_RESOURCE_PATH}${MCP_PATH}`,
  AUTHORIZATION_SERVER_PATH,
];

export const isAiAppPath = (pathname: string): boolean => AI_APP_PATHS.includes(pathname);
