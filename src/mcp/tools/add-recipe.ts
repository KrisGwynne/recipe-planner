import { z } from "zod";
import { addRecipe, getRecipeBySlug } from "@/data";
import { changeText, diffRecipes } from "@/recipes/diff";
import { defineTool, ToolError } from "../define-tool";
import { checkRecipe, countImport, recipeInput } from "./recipe-input";

export const addRecipeTool = defineTool({
  name: "add_recipe",
  title: "Add a recipe",
  description:
    "Saves a new recipe to the household, e.g. from a photo the user sent. Call get_recipe_format first, and send one recipe at a time. " +
    "It never replaces a recipe: if there's already one with the same id, nothing is saved and the answer says how yours differs. " +
    "Then ask the user whether to replace it with update_recipe or, if it's a different dish, add yours under another id. " +
    "Afterwards, give the user the link and tell them anything you had to guess or couldn't read. " +
    "If there's a photo of the finished dish, add it with add_recipe_photo.",
  scope: "recipes:write",
  input: z.object({ recipe: recipeInput }),
  output: z.strictObject({
    status: z.enum(["added", "already_exists"]).describe("already_exists: nothing was saved."),
    id: z.string(),
    name: z.string().describe("The name of the recipe saved under this id."),
    url: z.string(),
    differences: z.array(z.string()).describe("For already_exists: how yours differs from the saved one. Empty if they're the same."),
  }),
  async run({ ctx, origin }, input) {
    const recipe = checkRecipe(input.recipe);
    const url = `${origin}/recipes/${recipe.id}`;

    let saved = await getRecipeBySlug(ctx, recipe.id);
    if (!saved) {
      await countImport(ctx);
      if (await addRecipe(ctx, recipe)) return { status: "added" as const, id: recipe.id, name: recipe.name, url, differences: [] };
      // Added by someone else since we looked.
      saved = await getRecipeBySlug(ctx, recipe.id);
      if (!saved) throw new ToolError("Nothing was saved: that recipe changed at the same moment. Try again.");
    }
    return {
      status: "already_exists" as const,
      id: recipe.id,
      name: saved.name,
      url,
      differences: diffRecipes(saved.data, recipe).map(changeText),
    };
  },
});
