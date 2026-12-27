import { z } from "zod";
import { listRecipes } from "@/data";
import { applyState, CATEGORIES, categoriesOf, noFilters, SORTS, type SortKey } from "@/recipes/library-filter";
import { defineTool } from "../define-tool";

const MAX_LISTED = 100;

export const listRecipesTool = defineTool({
  name: "list_recipes",
  title: "List recipes",
  description:
    "Lists the household's saved recipes with the main facts about each: time, servings, nutrition per serving, whether it's a favourite, its rating and when it was last cooked. " +
    "Use it to find a recipe, to suggest what to cook, or to check whether a recipe is already saved. " +
    `At most ${MAX_LISTED} at a time: when total is higher, narrow it with search or the filters. Use get_recipe for ingredients and method.`,
  scope: "read",
  input: z.object({
    search: z.string().max(200).optional().describe("Words to find in the name, ingredients or source. Every word must match."),
    category: z.enum(CATEGORIES as [string, ...string[]]).optional().describe("Meat and fish dishes count as both."),
    max_total_mins: z.number().positive().optional().describe("Only recipes that take this long or less, including waiting."),
    favourites_only: z.boolean().optional(),
    sort: z
      .enum(SORTS.map((s) => s.key) as [SortKey, ...SortKey[]])
      .optional()
      .describe("name (default), recent (newest saved), quickest, calories (fewest), protein (most), rating (highest), notCooked (never cooked first, then longest ago), cooked (most recently cooked)."),
  }),
  output: z.strictObject({
    total: z.number().describe("How many matched, which can be more than are listed."),
    recipes: z.array(
      z.strictObject({
        id: z.string().describe("For get_recipe."),
        name: z.string(),
        url: z.string(),
        categories: z.array(z.string()),
        cuisine: z.string(),
        meal_type: z.array(z.string()),
        difficulty: z.string(),
        dietary: z.array(z.string()),
        serves: z.number(),
        total_mins: z.number(),
        kcal: z.number().describe("Per serving."),
        protein_g: z.number().describe("Per serving."),
        nutrition_source: z.string().describe("printed or estimated."),
        source: z.string(),
        favourite: z.boolean(),
        rating: z.number().nullable().describe("The household's rating out of 5, or null."),
        last_cooked: z.string().nullable().describe("YYYY-MM-DD, or null if never cooked."),
      }),
    ),
  }),
  async run({ ctx, origin }, input) {
    const found = applyState(await listRecipes(ctx), {
      q: input.search ?? "",
      sort: input.sort ?? "name",
      filters: {
        ...noFilters(),
        category: CATEGORIES.filter((c) => c === input.category),
        maxMins: input.max_total_mins ?? null,
        favourites: input.favourites_only ?? false,
      },
    });
    return {
      total: found.length,
      recipes: found.slice(0, MAX_LISTED).map((r) => ({
        id: r.slug,
        name: r.name,
        url: `${origin}/recipes/${r.slug}`,
        categories: categoriesOf(r),
        cuisine: r.cuisine,
        meal_type: r.mealType,
        difficulty: r.difficulty,
        dietary: r.dietary,
        serves: r.serves,
        total_mins: r.totalMins,
        kcal: r.kcal,
        protein_g: r.proteinG,
        nutrition_source: r.nutritionSource,
        source: r.sourceTitle,
        favourite: r.favourite,
        rating: r.rating,
        last_cooked: r.lastCooked,
      })),
    };
  },
});
