import type { McpTool } from "../define-tool";
import { addRecipeTool } from "./add-recipe";
import { addRecipePhotoTool } from "./add-recipe-photo";
import { getRecipeTool } from "./get-recipe";
import { getRecipeFormatTool } from "./get-recipe-format";
import { listRecipesTool } from "./list-recipes";
import { updateRecipeTool } from "./update-recipe";

/** Every tool. A connection only sees the ones its scopes allow. */
export const MCP_TOOLS: readonly McpTool[] = [listRecipesTool, getRecipeTool, getRecipeFormatTool, addRecipeTool, updateRecipeTool, addRecipePhotoTool];
