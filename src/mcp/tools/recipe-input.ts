import { z } from "zod";
import { reserveImports, type HouseholdContext } from "@/data";
import { MAX_FILE_BYTES, problemList } from "@/recipes/review";
import { validateRecipe } from "@/recipes/validate";
import type { Recipe } from "@/types/recipe";
import schema from "../../../schema/recipe.schema.json";
import { ToolError } from "../define-tool";

// A recipe sent by an AI app (PP-365), held to the same schema, size and
// hourly limit as one imported from a file.

/** The schema as part of a tool's input, with its own references pointing to where it now is. */
const nested = JSON.parse(JSON.stringify(schema).replaceAll('"#/properties/', '"#/properties/recipe/properties/')) as typeof schema;
const { type, required, properties, additionalProperties } = nested;

/** Published as the full schema, but checked by validateRecipe, whose messages say how to fix it. */
export const recipeInput = z
  .looseObject({})
  .meta({ type, required, properties, additionalProperties })
  .describe("The whole recipe. get_recipe_format explains how to fill it in.");

/** The recipe, checked, or a ToolError listing everything to fix. */
export function checkRecipe(value: unknown): Recipe {
  const bytes = Buffer.byteLength(JSON.stringify(value));
  if (bytes > MAX_FILE_BYTES) throw new ToolError(`That recipe is too big: ${Math.ceil(bytes / 1024)} KB, and the most is 256 KB.`);
  const result = validateRecipe(value);
  if (result.ok) return result.recipe;
  const problems = "fileProblem" in result ? [result.fileProblem] : result.problems;
  throw new ToolError(`Nothing was saved. Fix these and send the whole recipe again:\n\n${problemList(problems)}`);
}

/** Counts one recipe against the person's hourly limit, shared with importing files. */
export async function countImport(ctx: HouseholdContext): Promise<void> {
  const reservation = await reserveImports(ctx, 1);
  if (!reservation.ok) {
    throw new ToolError(`Nothing was saved: too many recipes were added in the last hour. Try again in about ${reservation.retryMinutes} minutes.`);
  }
}
