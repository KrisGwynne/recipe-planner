import { z } from "zod";
import { formatAmount, notesFor } from "@/recipes/quantity";
import type { Ingredient, Recipe } from "@/types/recipe";
import type { Slot } from "./plan";
import type { WeeklyItem } from "./weekly-shop";

// A meal plan's shopping list (PP-187, designs/shopping.html): the
// ingredients of everything the plan cooks, added up and in the order of the
// supermarket. It's worked out from the plan each time; only ticks are saved,
// with the amounts they were for. The weekly shop (PP-381) is on every list.
// Pure.
//
// Ingredients are only added together when they're surely the same thing.
// Anything less certain stays on its own line, next to the similar one.

export type Aisle = Ingredient["aisle"];

/** Sections in the order most supermarkets are laid out: fresh first, frozen last. */
export const SECTIONS: [Aisle, string][] = [
  ["fruit-veg", "Fruit & veg"],
  ["bakery", "Bakery"],
  ["meat", "Meat"],
  ["fish", "Fish"],
  ["dairy-eggs", "Dairy & eggs"],
  ["chilled", "Chilled"],
  ["tins-jars", "Tins & jars"],
  ["dried-goods", "Dried goods"],
  ["oils-sauces", "Oils & sauces"],
  ["herbs-spices", "Herbs & spices"],
  ["drinks", "Drinks"],
  ["other", "Other"],
  ["frozen", "Frozen"],
];
const CUPBOARD = "cupboard";

/**
 * What amounts are added up in: weights in g, volumes in ml, spoons in tsp,
 * things counted whole as "each", and any other unit as itself.
 */
const UNITS = [
  "g", "ml", "tsp", "each", "cup", "pinch", "handful", "bunch", "can", "jar", "pack", "clove", "slice", "sprig", "sheet", "piece",
] as const;
type Unit = (typeof UNITS)[number];

/** How much of something: a total in each unit it's needed in. Empty when no recipe gives an amount. */
export const amounts = z.partialRecord(z.enum(UNITS), z.number().positive().max(1e9));
export type Amounts = z.infer<typeof amounts>;

export const MAX_KEY = 200;

const TSP_ML = 5;
const TBSP_TSP = 3;
/** The most spoonfuls (6 tbsp) that still count as something from the cupboard. */
const CUPBOARD_TSP = 6 * TBSP_TSP;
/** Can be bought (or measured) in parts; everything else is rounded up to a whole one. */
const DIVISIBLE = new Set<Unit>(["g", "ml", "tsp", "cup", "pinch", "handful"]);
const EPSILON = 1e-6;

/** A meal that's cooked: not leftovers, and not from the freezer. */
export type Cook = {
  entryId: string;
  date: string;
  slot: Slot;
  /** The servings it makes: the recipe's own, or what was chosen for it (PP-379). */
  makes: number;
  /** Servings planned from it: the meal's own, its leftovers meals' and what's frozen. */
  planned: number;
  recipe: { slug: string; name: string; serves: number; ingredients: Recipe["ingredients"] };
};

/** One recipe's part of an item, for "what it's for" (design D). */
export type ShoppingUse = {
  entryId: string;
  date: string;
  slot: Slot;
  recipe: { slug: string; name: string };
  /** The servings the amount is for, and the page to open at. */
  servings: number;
  amount: string;
  /** What the recipe calls it, when that isn't the item's name. */
  calledAs?: string;
  notes?: string;
};

export type ShoppingItem = {
  key: string;
  name: string;
  /** "700 g", "1 bunch + 15 g", "4 pints + 300 ml" with a weekly amount, or "" when there's none. */
  amount: string;
  /** What a tick is saved with, to notice when more is needed later. */
  amounts: Amounts;
  /** Every recipe that uses it says it's optional. */
  optional: boolean;
  ticked: boolean;
  /** The amount it was ticked at, when more is needed now: it's no longer ticked. "" when that amount says nothing, as when only the weekly shop is new. */
  moreThan?: string;
  uses: ShoppingUse[];
  /** What it is on the weekly shop, if it's there. */
  weekly: WeeklyItem[];
};

export type ShoppingSection = { id: string; title: string; items: ShoppingItem[] };

// ---- Names ----

const IRREGULAR = new Map([
  ["leaves", "leaf"],
  ["loaves", "loaf"],
  ["halves", "half"],
  ["chillies", "chilli"],
  ["chilies", "chilli"],
  ["chiles", "chilli"],
  ["chili", "chilli"],
  ["chile", "chilli"],
  ["yogurt", "yoghurt"],
  ["yogurts", "yoghurt"],
  ["veg", "vegetable"],
]);

function singular(word: string): string {
  const known = IRREGULAR.get(word);
  if (known) return known;
  if (word.length <= 3 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(o|ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

// "Dried oregano" and "oregano" are the same thing among the herbs and
// spices, as are "ground cumin" and "cumin". Only these: "dried chilli" and
// "ground chilli" aren't the same, nor "ground coriander" and "dried coriander".
const DRIED_HERBS = new Set(["oregano", "thyme", "basil", "rosemary", "sage", "mint", "dill", "tarragon", "marjoram", "mixed herb", "bay leaf"]);
const GROUND_SPICES = new Set(["cumin", "turmeric", "cinnamon", "ginger", "nutmeg", "allspice", "black pepper", "white pepper"]);

const TEMPERATURES = new Set(["hot", "cold", "warm", "boiling"]);
const WATER = new Set(["water", ...TEMPERATURES, "iced", "tepid", "lukewarm", "tap", "just", "freshly", "recently", "boiled", "cooled"]);

function without(words: string[], ...dropped: string[]): string[] {
  const kept = words.filter((w) => !dropped.includes(w));
  return kept.length > 0 ? kept : words;
}

/** An ingredient's name with everything that doesn't change what you'd buy taken out: "Fresh Red Onions" -> "red onion". */
export function plainName(item: string, aisle: Aisle): string {
  const cleaned = item
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}%&]+/gu, " ")
    .trim();
  let words = cleaned.split(" ").filter(Boolean).map(singular);
  if (words.length === 0) return item.trim().toLowerCase();

  if (aisle === "fruit-veg") {
    words = without(words, "fresh");
    if (words.at(-1) === "pepper") words = without(words, "bell");
  } else if (aisle === "tins-jars") {
    words = without(words, "tinned", "canned");
  } else if (aisle === "herbs-spices") {
    words = without(words, "freshly");
    const rest = words.slice(1).join(" ");
    if ((words[0] === "dried" && DRIED_HERBS.has(rest)) || (words[0] === "ground" && GROUND_SPICES.has(rest))) return rest;
  }
  if (words.at(-1) === "stock") words = without(words, ...TEMPERATURES);
  return words.join(" ");
}

/** Water from the tap, which some recipes list ("boiling water"). Not coconut or sparkling water. */
function isWater(plain: string): boolean {
  const words = plain.split(" ");
  return words.includes("water") && words.every((w) => WATER.has(w));
}

/** The word a name is mainly about, so kinds of onion sort together: "red onion" -> "onion", "tuna in olive oil" -> "tuna". */
export function mainWord(plain: string): string {
  const [before] = plain.split(/ (?:in|with|for|or|of|from) /);
  return before.split(" ").at(-1) ?? plain;
}

// ---- Amounts ----

type Total = { qty: number; grams?: number };

/** An ingredient's scaled amount in the unit it's added up in. Null for "to taste". */
function measure(ingredient: Ingredient, scale: number): { unit: Unit; total: Total } | null {
  const { qty, unit } = ingredient;
  if (qty === null) return null;
  const scaled = qty * scale;
  const grams = ingredient.grams === undefined ? undefined : ingredient.grams * scale;
  switch (unit) {
    case "kg":
      return { unit: "g", total: { qty: scaled * 1000 } };
    case "l":
      return { unit: "ml", total: { qty: scaled * 1000 } };
    case "tbsp":
      return { unit: "tsp", total: { qty: scaled * TBSP_TSP } };
    case "g":
    case "ml":
    case "tsp":
      return { unit, total: { qty: scaled } };
    case "cup":
    case "handful":
      // Easier to buy by weight, when the recipe gives one.
      return grams === undefined ? { unit, total: { qty: scaled } } : { unit: "g", total: { qty: grams } };
    default:
      return { unit: unit ?? "each", total: { qty: scaled, grams } };
  }
}

function roundUp(unit: Unit, qty: number): number {
  return DIVISIBLE.has(unit) ? qty : Math.max(1, Math.ceil(qty - EPSILON));
}

function formatUnit(unit: Unit, qty: number): string {
  if (unit === "each") return formatAmount(qty, null);
  if (unit === "g" || unit === "ml") {
    return Math.round(qty) >= 1000 ? formatAmount(qty / 1000, unit === "g" ? "kg" : "l") : formatAmount(qty, unit);
  }
  if (unit === "tsp") {
    // In tablespoons when that's a whole or half number of them, or a lot: "2 tbsp", but "4 tsp".
    const halves = (qty / TBSP_TSP) * 2;
    const neat = qty >= TBSP_TSP - EPSILON && Math.abs(halves - Math.round(halves)) < EPSILON;
    return neat || qty >= 12 ? formatAmount(qty / TBSP_TSP, "tbsp") : formatAmount(qty, "tsp");
  }
  return formatAmount(qty, unit);
}

/** "1 bunch + 15 g". Each amount keeps its number and unit on one line. */
function formatAmounts(of: Amounts, grams: Partial<Record<Unit, number>> = {}): string {
  return UNITS.filter((unit) => of[unit] !== undefined)
    // Whole things first, then what's weighed or measured.
    .sort((a, b) => Number(DIVISIBLE.has(a)) - Number(DIVISIBLE.has(b)))
    .map((unit) => {
      const text = noBreak(formatUnit(unit, of[unit]!));
      return grams[unit] === undefined ? text : `${text} (${noBreak(formatUnit("g", grams[unit]))})`;
    })
    .join(" + ");
}

function noBreak(text: string): string {
  return text.replaceAll(" ", "\u00a0");
}

/** Spoonfuls and ml together, in ml. */
function volume(of: Amounts): number {
  return (of.ml ?? 0) + (of.tsp ?? 0) * TSP_ML;
}

/** Whether what was ticked still covers what's needed. Spoonfuls and ml can cover each other, since the plan can change which it's added up in. */
function covers(had: Amounts, needed: Amounts): boolean {
  if (volume(had) + EPSILON < volume(needed)) return false;
  return UNITS.every((unit) => unit === "ml" || unit === "tsp" || (had[unit] ?? 0) + EPSILON >= (needed[unit] ?? 0));
}

/** Spices, sauces, dry goods and the like (a splash of sherry) needed only by the spoonful, or with no amount: probably in already. */
function inCupboard(aisle: Aisle, needed: Amounts): boolean {
  if (!["herbs-spices", "oils-sauces", "dried-goods", "tins-jars", "drinks"].includes(aisle)) return false;
  const small: Unit[] = aisle === "herbs-spices" ? ["tsp", "pinch", "each", "sprig"] : ["tsp", "pinch"];
  return UNITS.every((unit) => needed[unit] === undefined || small.includes(unit)) && (needed.tsp ?? 0) <= CUPBOARD_TSP + EPSILON;
}

// ---- The list ----

/** The servings to buy for: all that the cook makes, or more when more is planned from it. */
export function servingsToBuy(cook: Pick<Cook, "planned" | "makes">): number {
  return Math.max(cook.makes, Math.ceil(cook.planned - EPSILON));
}

type Line = {
  key: string;
  aisle: Aisle;
  plain: string;
  names: string[];
  totals: Map<Unit, Total>;
  /** Some recipe wants it without saying how much. */
  someMore: boolean;
  optional: boolean;
  uses: (ShoppingUse & { item: string })[];
  weekly: WeeklyItem[];
};

/** The name most recipes use, or the shortest of them. Stock is bought cold: "hot vegetable stock" is "Vegetable stock". */
function displayName(items: string[]): string {
  const names = items.map((item) => item.replace(/^(hot|cold|warm|boiling) (?=.*\bstock$)/i, ""));
  const count = (name: string) => names.filter((n) => n.toLowerCase() === name.toLowerCase()).length;
  const best = names.reduce((a, b) => (count(b) > count(a) || (count(b) === count(a) && b.length < a.length) ? b : a));
  return best.charAt(0).toUpperCase() + best.slice(1);
}

function toItem(line: Line, ticks: ReadonlyMap<string, Amounts>, weeklyTicks: ReadonlySet<string>): ShoppingItem {
  const { totals } = line;
  const spoons = totals.get("tsp");
  const ml = totals.get("ml");
  if (spoons && ml) {
    totals.set("ml", { qty: ml.qty + spoons.qty * TSP_ML });
    totals.delete("tsp");
  }
  const needed: Amounts = {};
  const grams: Partial<Record<Unit, number>> = {};
  for (const [unit, total] of totals) {
    needed[unit] = roundUp(unit, total.qty);
    // The weight of what's needed, unless that was rounded up.
    if (total.grams !== undefined && Math.abs(needed[unit] - total.qty) < EPSILON) grams[unit] = total.grams;
  }
  const measured = formatAmounts(needed, grams);
  const amount = [...line.weekly.map((w) => w.amount), measured && line.someMore ? `${measured} + extra` : measured].filter(Boolean).join(" + ");
  // What the household calls it, if it's on the weekly shop.
  const name = line.weekly[0]?.name ?? displayName(line.names);
  const had = ticks.get(line.key);
  const covered = had !== undefined && covers(had, needed);
  const ticked = covered && (line.weekly.length === 0 || weeklyTicks.has(line.key));
  return {
    key: line.key,
    name,
    amount,
    amounts: needed,
    optional: line.optional,
    ticked,
    ...(had && !ticked ? { moreThan: covered ? "" : formatAmounts(had) } : {}),
    uses: line.uses.map(({ item, ...use }) => (item.toLowerCase() === name.toLowerCase() ? use : { ...use, calledAs: item })),
    weekly: line.weekly,
  };
}

/**
 * The shopping list for these cooks, in sections, leaving out empty ones.
 * `ticks` are the amounts each item was ticked at, by key. An item stays
 * ticked until the plan needs more of it than that. `weekly` is what the
 * weekly shop adds, on the same line as a recipe's when it's the same thing;
 * `weeklyTicks` are the keys ticked with it on the line, since an earlier
 * tick was only for the recipes.
 */
export function shoppingList(
  cooks: Cook[],
  ticks: ReadonlyMap<string, Amounts> = new Map(),
  weekly: WeeklyItem[] = [],
  weeklyTicks: ReadonlySet<string> = new Set(),
): ShoppingSection[] {
  const lines = new Map<string, Line>();
  const lineFor = (aisle: Aisle, plain: string): Line => {
    const key = `${aisle}:${plain}`.slice(0, MAX_KEY);
    const line = lines.get(key) ?? { key, aisle, plain, names: [], totals: new Map(), someMore: false, optional: true, uses: [], weekly: [] };
    lines.set(key, line);
    return line;
  };
  for (const item of weekly) {
    const line = lineFor(item.aisle, plainName(item.name, item.aisle));
    line.weekly.push(item);
    line.optional = false;
  }
  for (const cook of cooks) {
    const servings = servingsToBuy(cook);
    const scale = servings / cook.recipe.serves;
    for (const ingredient of cook.recipe.ingredients) {
      const notes = notesFor(ingredient, cook.recipe.serves, servings);
      const plain = plainName(ingredient.item, ingredient.aisle);
      if (isWater(plain)) continue;
      const line = lineFor(ingredient.aisle, plain);
      line.names.push(ingredient.item);
      line.optional &&= ingredient.optional === true;
      const measured = measure(ingredient, scale);
      if (measured) {
        const { unit, total } = measured;
        const sofar = line.totals.get(unit);
        line.totals.set(unit, {
          qty: (sofar?.qty ?? 0) + total.qty,
          // Only when every recipe gives a weight.
          grams: total.grams === undefined || (sofar && sofar.grams === undefined) ? undefined : (sofar?.grams ?? 0) + total.grams,
        });
      } else {
        line.someMore = true;
      }
      line.uses.push({
        entryId: cook.entryId,
        date: cook.date,
        slot: cook.slot,
        recipe: { slug: cook.recipe.slug, name: cook.recipe.name },
        servings,
        amount: measured ? noBreak(formatAmount(ingredient.qty! * scale, ingredient.unit)) : "",
        item: ingredient.item,
        ...(notes ? { notes: notes.forServes ? `${notes.text} (for ${notes.forServes})` : notes.text } : {}),
      });
    }
  }

  const sorted = [...lines.values()].sort(
    (a, b) => mainWord(a.plain).localeCompare(mainWord(b.plain), "en") || a.plain.localeCompare(b.plain, "en"),
  );
  const sections = new Map<string, ShoppingItem[]>();
  for (const line of sorted) {
    const item = toItem(line, ticks, weeklyTicks);
    // The weekly shop is bought every week, however little recipes need.
    const id = line.weekly.length === 0 && inCupboard(line.aisle, item.amounts) ? CUPBOARD : line.aisle;
    sections.set(id, [...(sections.get(id) ?? []), item]);
  }
  return [...SECTIONS, [CUPBOARD, "Check the cupboard"] as const].flatMap(([id, title]) => {
    const items = sections.get(id);
    return items ? [{ id, title, items }] : [];
  });
}

/** The section for things probably in already, which has its own wording. */
export function isCupboard(section: { id: string }): boolean {
  return section.id === CUPBOARD;
}
