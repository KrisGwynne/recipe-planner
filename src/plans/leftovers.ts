import { MAX_PORTIONS, MAX_SERVINGS, MIN_PORTIONS, daysBetween, formatDay, formatPortions, servingsPlanned, type Slot } from "./plan";

// Leftovers in a plan (PP-180, designs/leftovers.html). A planned recipe is a
// cook or a leftovers meal eating from an earlier cook, in this plan or the
// plan just before. What a cook has left is the servings it makes less its
// own and its leftovers meals' (each counted with its own plan's people).

/**
 * The most days after its cook leftovers can be planned for. Meals in the
 * same plan, or in the next of two weekly plans, are never further apart; it
 * keeps out a cook from long ago when there's been a gap between plans.
 */
export const MAX_LEFTOVER_DAYS = 14;

/** Where a cook's leftovers go, as getPlan returns them. */
export type LeftoversMeal = { entryId: string; planId: string; date: string; dayIndex: number; slot: Slot; servings: number };

/** Where a leftovers meal comes from, and what its cook still has left besides. */
export type LeftoversSource = { entryId: string; planId: string; date: string; slot: Slot; left: number };

/** The freezer item a meal eats from (PP-189), and what it has that no meal is planned to eat. */
export type FreezerSource = { itemId: string; frozenOn: string; free: number };

/** A cook's leftovers frozen (PP-189): the freezer item, how many went in, and the meals planned from it in any plan. */
export type Frozen = { itemId: string; frozenOn: string; servings: number; meals: LeftoversMeal[] };

type Cook = {
  portionsPerPerson: number;
  /** The servings it makes: the recipe's own, or what was chosen for it (PP-379). */
  makes: number;
  leftoversOf: LeftoversSource | null;
  leftoversTo: LeftoversMeal[];
  fromFreezer?: FreezerSource | null;
  frozen?: Frozen | null;
};

/** Whether a planned recipe is eaten from somewhere (leftovers or the freezer) rather than cooked. */
export function eatenFrom(entry: Pick<Cook, "leftoversOf" | "fromFreezer">): boolean {
  return Boolean(entry.leftoversOf || entry.fromFreezer);
}

/** Servings a cook's leftovers are spoken for: planned as leftovers meals or frozen. */
function spokenFor(entry: Cook): number {
  return plannedLeftovers(entry) + (entry.frozen?.servings ?? 0);
}

/** Servings planned as leftovers of a cook. */
export function plannedLeftovers(entry: Pick<Cook, "leftoversTo">): number {
  return entry.leftoversTo.reduce((sum, meal) => sum + meal.servings, 0);
}

/**
 * What a cook has left that isn't planned: below 0 when more is planned than
 * it makes (the plan's people went up, Kris 2026-10-18). Always 0 for a
 * leftovers meal, which has no leftovers of its own.
 */
export function unplanned(entry: Cook, people: number): number {
  if (eatenFrom(entry)) return 0;
  const left = entry.makes - servingsPlanned(people, entry.portionsPerPerson);
  // A cook planned past what it makes, with nothing planned from it, isn't flagged (2026-10-14).
  if (spokenFor(entry) === 0) return Math.max(0, left);
  return left - spokenFor(entry);
}

/** Portions each, in halves, that `servings` covers for `people`. */
function halvesFor(servings: number, people: number): number {
  return Math.floor((servings * 2) / people) / 2;
}

/**
 * The most portions each a cook can go up to: anything while nothing is
 * planned from it, else no more than leaves its planned and frozen leftovers
 * whole (leftovers design B). Never below where it is now.
 */
export function maxCookPortions(entry: Cook, people: number): number {
  if (spokenFor(entry) === 0) return MAX_PORTIONS;
  const room = halvesFor(entry.makes - spokenFor(entry), people);
  return Math.min(MAX_PORTIONS, Math.max(entry.portionsPerPerson, room, MIN_PORTIONS));
}

/** Servings that will be eaten or frozen from a cook, in whole servings: its own meal's, its leftovers meals' and the freezer's. */
function servingsNeeded(entry: Cook, people: number): number {
  return Math.ceil(servingsPlanned(people, entry.portionsPerPerson) + spokenFor(entry));
}

/** The fewest servings a cook can go down to: what's needed from it, or where it is now if that's less already (cook once design E). */
export function minCookServings(entry: Cook, people: number): number {
  const needed = servingsNeeded(entry, people);
  // Over the limit only the recipe's own servings are allowed, so there's nothing lower to go to.
  return needed > MAX_SERVINGS ? entry.makes : Math.min(entry.makes, needed);
}

/** The servings a cook's recipe page opens at: all it makes, or more when more is needed (2026-12-30). */
export function servingsCooked(entry: Cook, people: number): number {
  // A big batch recipe cooked whole: the page opens at its own servings.
  if (entry.makes > MAX_SERVINGS) return entry.makes;
  return Math.min(MAX_SERVINGS, Math.max(entry.makes, servingsNeeded(entry, people)));
}

/**
 * The most portions each a leftovers meal can have: its own plus what the
 * cook has left (design E), or for a meal from the freezer, what's free there.
 */
export function maxLeftoverPortions(entry: Cook, people: number): number {
  const left = entry.leftoversOf?.left ?? entry.fromFreezer?.free ?? 0;
  const room = halvesFor(servingsPlanned(people, entry.portionsPerPerson) + left, people);
  return Math.min(MAX_PORTIONS, Math.max(entry.portionsPerPerson, room));
}

/**
 * Portions each a new leftovers meal starts at (design C): 1, or less when
 * fewer are left; null when there isn't even ½ each.
 */
export function startingPortions(left: number, people: number): number | null {
  const each = Math.min(1, halvesFor(left, people));
  return each < MIN_PORTIONS ? null : each;
}

/** The most portions each `left` servings allow, for the Plan them stepper. */
export function mostPortions(left: number, people: number): number {
  return Math.min(MAX_PORTIONS, halvesFor(left, people));
}

/**
 * "Mon dinner" in the same plan, "Sat 10 dinner" in another (design A). In
 * the wide grid the meal is left out when it's the one the tag is on
 * (`besides`): "Mon" (meal plans M).
 */
export function mealLabel(meal: { planId: string; date: string; slot: Slot }, planId: string, besides?: Slot): string {
  const [weekday, day] = formatDay(meal.date).split(" ");
  const date = meal.planId === planId ? weekday : `${weekday} ${day}`;
  return meal.slot === besides ? date : `${date} ${meal.slot}`;
}

/** "2 for Wed lunch" on a cook (design A), or "2 for Wed" as in mealLabel. */
export function leftoversFor(meal: LeftoversMeal, planId: string, besides?: Slot): string {
  return `${formatPortions(meal.servings)} for ${mealLabel(meal, planId, besides)}`;
}

/** "1 more planned than left over" (Kris, 2026-10-18). */
export function overPlanned(n: number): string {
  return `${formatPortions(-n)} more planned than left over`;
}

/**
 * How many days old leftovers will be by the meal, when it's 2 or more (the
 * picker's amber warning, design D: food safety advice is to eat them within
 * 2 days), else null.
 */
export function daysOld(cookDate: string, mealDate: string): number | null {
  const days = daysBetween(cookDate, mealDate);
  return days >= 2 ? days : null;
}
