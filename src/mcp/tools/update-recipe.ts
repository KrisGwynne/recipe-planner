import { z } from "zod";
import { getRecipeBySlug, updateRecipe } from "@/data";
import { changeText, diffRecipes } from "@/recipes/diff";
import { defineTool, ToolError } from "../define-tool";
import { recipeNotFound } from "./get-recipe";
import { checkRecipe, countImport, recipeInput } from "./recipe-input";

export const updateRecipeTool = defineTool({
  name: "update_recipe",
  title: "Update a recipe",
  description:
    "Replaces a saved recipe, when the user asks to correct or change it. The old version isn't kept, so get it with get_recipe first, change only what the user asked for, " +
    "and send the whole recipe back with the same id. The household's notes, rating and cooking history stay. " +
    "Tell the user what changed.",
  scope: "recipes:write",
  destructive: true,
  input: z.object({ recipe: recipeInput }),
  output: z.strictObject({
    status: z.enum(["updated", "unchanged"]).describe("unchanged: what you sent is what was already saved."),
    id: z.string(),
    name: z.string(),
    url: z.string(),
    changes: z.array(z.string()),
  }),
  async run({ ctx, origin }, input) {
    const recipe = checkRecipe(input.recipe);
    const saved = await getRecipeBySlug(ctx, recipe.id);
    if (!saved) throw new ToolError(`${recipeNotFound(recipe.id)} To save a new one, use add_recipe.`);

    const changes = diffRecipes(saved.data, recipe).map(changeText);
    if (changes.length > 0) {
      await countImport(ctx);
      if (!(await updateRecipe(ctx, recipe))) throw new ToolError(recipeNotFound(recipe.id));
    }
    return {
      status: changes.length > 0 ? ("updated" as const) : ("unchanged" as const),
      id: recipe.id,
      name: recipe.name,
      url: `${origin}/recipes/${recipe.id}`,
      changes,
    };
  },
});
