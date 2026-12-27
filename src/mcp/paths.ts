/** Where the MCP server is: the address people paste into their AI app, so it can't change. */
export const MCP_PATH = "/api/mcp";

/**
 * What AI apps call with no session: each checks its own caller. Exact paths,
 * so nothing added under one is let through by accident (src/auth/routes.ts).
 */
const AI_APP_PATHS: readonly string[] = [MCP_PATH];

export const isAiAppPath = (pathname: string): boolean => AI_APP_PATHS.includes(pathname);
