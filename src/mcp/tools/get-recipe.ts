import { z } from "zod";
import { getRecipeBySlug } from "@/data";
import { defineTool, ToolError } from "../define-tool";

/** The same for a recipe that doesn't exist and one in another household. */
export const recipeNotFound = (id: string) =>
  `There's no recipe with the id "${id}" in this household. Use list_recipes to see the ones there are.`;

/** When a recipe was last saved, so update_recipe can tell whether the app's copy is out of date. */
export const recipeVersion = z.iso.datetime().describe("Which saved version this is, for update_recipe.");

export const recipeId = z.string().max(200).describe("The recipe's id, from list_recipes.");

export const getRecipeTool = defineTool({
  name: "get_recipe",
  title: "Get a recipe",
  description: "Gives one saved recipe in full: ingredients with quantities, method, times, nutrition, storage, variations and where it's from.",
  scope: "read",
  input: z.object({ id: recipeId }),
  output: z.strictObject({
    url: z.string(),
    version: recipeVersion,
    recipe: z.looseObject({}).describe("The whole recipe file, as it was added."),
  }),
  async run({ ctx, origin }, { id }) {
    const found = await getRecipeBySlug(ctx, id);
    if (!found) throw new ToolError(recipeNotFound(id));
    return { url: `${origin}/recipes/${found.slug}`, version: found.updatedAt.toISOString(), recipe: { ...found.data } };
  },
});
