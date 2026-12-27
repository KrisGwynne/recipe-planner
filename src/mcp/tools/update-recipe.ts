import { z } from "zod";
import { getRecipeBySlug, updateRecipe } from "@/data";
import { changeText, diffRecipes } from "@/recipes/diff";
import { defineTool, ToolError } from "../define-tool";
import { recipeNotFound, recipeVersion } from "./get-recipe";
import { checkRecipe, countImport, recipeInput } from "./recipe-input";

const CHANGED =
  "Nothing was saved: this recipe has changed since you read it. Call get_recipe again and make the user's change to that copy.";

export const updateRecipeTool = defineTool({
  name: "update_recipe",
  title: "Update a recipe",
  description:
    "Replaces a saved recipe, when the user asks to correct or change it. The old version isn't kept, so get it with get_recipe first, change only what the user asked for, " +
    "and send the whole recipe back with the same id and the version get_recipe gave. The household's notes, rating and cooking history stay. " +
    "Tell the user what changed.",
  scope: "recipes:write",
  destructive: true,
  input: z.object({
    recipe: recipeInput,
    version: z.iso.datetime().describe("The version get_recipe gave with the copy you changed. If the recipe has been saved since, nothing is changed."),
  }),
  output: z.strictObject({
    status: z.enum(["updated", "unchanged"]).describe("unchanged: what you sent is what was already saved."),
    id: z.string(),
    name: z.string(),
    url: z.string(),
    version: recipeVersion,
    changes: z.array(z.string()),
  }),
  async run({ ctx, origin }, input) {
    const recipe = checkRecipe(input.recipe);
    const saved = await getRecipeBySlug(ctx, recipe.id);
    if (!saved) throw new ToolError(`${recipeNotFound(recipe.id)} To save a new one, use add_recipe.`);

    let version = saved.updatedAt;
    if (version.getTime() !== Date.parse(input.version)) throw new ToolError(CHANGED);

    const changes = diffRecipes(saved.data, recipe).map(changeText);
    if (changes.length > 0) {
      await countImport(ctx);
      const updated = await updateRecipe(ctx, recipe, version);
      if (!updated) throw new ToolError(CHANGED);
      version = updated.updatedAt;
    }
    return {
      status: changes.length > 0 ? ("updated" as const) : ("unchanged" as const),
      id: recipe.id,
      name: recipe.name,
      url: `${origin}/recipes/${recipe.id}`,
      version: version.toISOString(),
      changes,
    };
  },
});
