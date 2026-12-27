import type { McpTool } from "../define-tool";
import { getRecipeTool } from "./get-recipe";
import { listRecipesTool } from "./list-recipes";

/** Every tool. A connection only sees the ones its scopes allow. */
export const MCP_TOOLS: readonly McpTool[] = [listRecipesTool, getRecipeTool];
