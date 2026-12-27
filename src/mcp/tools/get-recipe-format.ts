import { z } from "zod";
import { readProjectFile, readRecipeRules } from "@/help/claude-project";
import { defineTool } from "../define-tool";

export const getRecipeFormatTool = defineTool({
  name: "get_recipe_format",
  title: "Get the recipe format",
  description:
    "The rules for writing a recipe, with an example. Call it once before the first add_recipe or update_recipe in a conversation: it says how to handle units, nutrition that isn't printed, sources and anything you can't read.",
  scope: "recipes:write",
  readOnly: true,
  input: z.object({}),
  output: z.strictObject({ rules: z.string(), example: z.looseObject({}) }),
  async run() {
    const [rules, example] = await Promise.all([readRecipeRules(), readProjectFile("lemony-tuna-tomato-caper-pasta.json")]);
    return { rules, example: JSON.parse(example!) as Record<string, unknown> };
  },
});
