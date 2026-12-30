"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/icon";
import { categoryDotClasses, categoryLabels, categoryOf } from "@/components/ui/badge";
import type { PlanEntry } from "@/data";
import { cx } from "@/lib/cx";
import { approx } from "@/lib/format";
import { frozenLabel } from "@/plans/freezer";
import { leftoversFor, mealLabel, overPlanned, unplanned } from "@/plans/leftovers";
import { dayTotals, entryLine, entryNutrition, kcal, leftOver, whole, type Totals } from "@/plans/nutrition";
import { SLOTS, formatDay, formatPortions, planDay, slotLabels, type Slot } from "@/plans/plan";
import { browsingCategory } from "@/recipes/derive";
import type { DietaryFlag } from "@/types/recipe";
import { EntrySheet } from "./entry-sheet";

export type BoardPlan = { id: string; name: string; startDate: string; days: number; people: number };

/** The plan that starts next, for planning leftovers next week (leftovers design C). */
export type NextPlan = BoardPlan | null;

const focus = "focus-visible:outline-2 focus-visible:outline-primary";

/** The recipe picker for a day and meal (design E), filtered to that meal to start with. */
export function addHref(planId: string, dayIndex: number, slot: Slot): string {
  return `/plans/${planId}/add?day=${dayIndex}&slot=${slot}&meal=${slot}`;
}

/**
 * Filling a plan (designs/src/meal-plans.html D, F, G, I and M to P). On
 * phones, a card per day under a sticky day strip; from md up, the grid of
 * days across and meals down. Both open the same entry sheet. Each day shows each
 * person's total, and each recipe its nutrition per person and any
 * leftovers (PP-172).
 */
export function PlanBoard({
  plan,
  next,
  entries,
  today,
}: {
  plan: BoardPlan;
  next: NextPlan;
  entries: PlanEntry[];
  today: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = entries.find((e) => e.id === openId);
  const days = Array.from({ length: plan.days }, (_, dayIndex) => ({
    dayIndex,
    date: planDay(plan, dayIndex),
    entries: entries.filter((e) => e.dayIndex === dayIndex),
    totals: dayTotals(entries, dayIndex),
  }));

  return (
    <>
      <div className="md:hidden">
        <DayStrip plan={plan} days={days} today={today} />
        <ol className="mt-3 px-5 space-y-3">
          {days.map((day) => (
            <DayCard key={day.date} plan={plan} day={day} today={today} onOpen={setOpenId} />
          ))}
        </ol>
      </div>
      <div className="hidden md:block">
        <PlanGridView plan={plan} days={days} today={today} onOpen={setOpenId} />
      </div>
      {open && (
        <EntrySheet
          key={open.id}
          today={today}
          plan={plan}
          next={next}
          entry={open}
          entries={entries}
          onOpen={setOpenId}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}

type Day = { dayIndex: number; date: string; entries: PlanEntry[]; totals: Totals | null };

/**
 * The days to jump between (design D), stuck under the header. The day being
 * read is solid ink; today, when it isn't, has a tomato ring (design I).
 */
function DayStrip({ plan, days, today }: { plan: BoardPlan; days: Day[]; today: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  const dayCount = days.length;
  const todayIndex = days.findIndex((day) => day.date === today);

  useEffect(() => {
    function onScroll() {
      const line = (strip.current?.getBoundingClientRect().bottom ?? 0) + 16;
      let index = 0;
      for (let i = 0; i < dayCount; i++) {
        const card = document.getElementById(`day-${i}`);
        if (card && card.getBoundingClientRect().top <= line) index = i;
      }
      setCurrent(index);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [dayCount]);

  // Open on today (or the first day, for a plan that hasn't started), unless a day is in the URL.
  useEffect(() => {
    if (!window.location.hash && todayIndex > 0) {
      document.getElementById(`day-${todayIndex}`)?.scrollIntoView({ block: "start" });
    }
  }, [todayIndex]);

  return (
    <div ref={strip} className="sticky top-0 z-20 bg-bg mt-3 px-4 pb-2 border-b border-line">
      <ol
        aria-label={`Days of ${plan.name}`}
        className="grid grid-flow-col auto-cols-[calc((100%-1.5rem)/7)] gap-1 overflow-x-auto pt-1"
      >
        {days.map((day) => {
          const [weekday, date] = formatDay(day.date).split(" ");
          const active = current === day.dayIndex;
          return (
            <li key={day.date}>
              <a
                href={`#day-${day.dayIndex}`}
                aria-current={active ? "true" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(`day-${day.dayIndex}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                  window.history.replaceState(null, "", `#day-${day.dayIndex}`);
                }}
                className={cx(
                  "h-12 rounded-control flex flex-col items-center justify-center",
                  focus,
                  active ? "bg-ink text-bg" : day.entries.length === 0 && "text-ink-subtle",
                  !active && day.date === today && "ring-2 ring-primary ring-inset",
                )}
              >
                <span className={cx("text-[11px] font-medium", !active && day.entries.length > 0 && "text-ink-muted")}>
                  {weekday}
                </span>
                <span className="font-semibold tabular-nums leading-none">{date}</span>
              </a>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * A day on a phone (design D and I): its meals in order, then a "+" for each
 * meal, so a second recipe (a side) can join a planned meal. An empty day
 * says "Nothing planned" and shows the "+" buttons when tapped.
 */
function DayCard({
  plan,
  day,
  today,
  onOpen,
}: {
  plan: BoardPlan;
  day: Day;
  today: string;
  onOpen: (entryId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const empty = day.entries.length === 0;
  const heading = (
    <>
      <h2 className="font-semibold">{formatDay(day.date)}</h2>
      {day.date === today && (
        <span className="h-5 px-1.5 rounded-full bg-primary-soft text-primary text-xs font-semibold inline-flex items-center">
          Today
        </span>
      )}
    </>
  );

  return (
    <li
      id={`day-${day.dayIndex}`}
      className={cx(
        "scroll-mt-20 rounded-card px-4 pt-3 pb-3",
        empty ? "border border-dashed border-line" : "bg-surface border border-line",
      )}
    >
      {empty && !expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-expanded={false}
          className={cx("w-full flex items-baseline gap-2 text-left rounded-control", focus)}
        >
          {heading}
          <span className="ml-auto text-sm text-ink-subtle">Nothing planned</span>
        </button>
      ) : (
        <div className="flex items-baseline gap-2">
          {heading}
          {day.totals && <DayTotal totals={day.totals} />}
        </div>
      )}
      {SLOTS.map((slot) => {
        const inSlot = day.entries.filter((e) => e.slot === slot);
        if (inSlot.length === 0) return null;
        return (
          <section key={slot} aria-label={slotLabels[slot]}>
            <h3 className="mt-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">{slotLabels[slot]}</h3>
            <ul>
              {inSlot.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(entry.id)}
                    className={cx("mt-1 w-full flex items-center gap-3 min-h-12 text-left rounded-control", focus)}
                  >
                    <CategoryBar entry={entry} />
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold leading-snug">{entry.recipe.name}</span>
                      <span className="sr-only">{categoryLabels[categoryOfEntry(entry)]}</span>
                      <span className="block text-sm text-ink-muted tabular-nums">{entryLine(entry)}</span>
                      <LeftoverBadges plan={plan} entry={entry} today={today} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {(!empty || expanded) && (
        // All four fit one row on a phone; the icon goes on the narrowest.
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {SLOTS.map((slot) => (
            <Link
              key={slot}
              href={addHref(plan.id, day.dayIndex, slot)}
              aria-label={`Add ${slot}, ${formatDay(day.date)}`}
              className={cx(
                "h-11 min-w-0 px-1 rounded-full border border-dashed border-line text-[13px] font-medium text-ink-muted",
                "inline-flex items-center justify-center gap-0.5 hover:border-primary hover:text-primary",
                focus,
              )}
            >
              <Icon name="plus" className="size-3.5 shrink-0 max-[379px]:hidden" />
              {slotLabels[slot]}
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

/** Each person's total for the day (design D): "672 kcal", or "~825 kcal" muted when estimated. */
function DayTotal({ totals }: { totals: Totals }) {
  return (
    <p className={cx("ml-auto text-sm tabular-nums", totals.estimated && "text-ink-muted")}>
      <span className="sr-only">Each person: </span>
      {totals.estimated ? (
        kcal(totals)
      ) : (
        <>
          <b>{whole(totals.kcal)}</b> <span className="text-ink-muted">kcal</span>
        </>
      )}
    </p>
  );
}

/**
 * Where a recipe's leftovers stand (meal plans D and I, leftovers design A):
 * a leftovers meal says where it's from (a cook or the freezer); a cook says
 * where its leftovers go ("2 for Wed lunch", "4 to freeze") and, in amber,
 * what isn't planned or is over-planned. In the wide grid (`compact`) they
 * wrap in the narrow columns, so they grow with their text, and they only
 * name a meal that isn't the entry's own (meal plans M).
 */
function LeftoverBadges({
  plan,
  entry,
  today,
  compact = false,
}: {
  plan: BoardPlan;
  entry: PlanEntry;
  today: string;
  compact?: boolean;
}) {
  const chip = cx(
    "text-xs font-semibold inline-flex gap-1",
    compact ? "rounded-md px-1.5 py-0.5 items-start" : "rounded-full h-6 px-2 items-center",
  );
  const icon = cx("size-3.5 shrink-0", compact && "mt-px");
  const besides = compact ? entry.slot : undefined;
  if (entry.fromFreezer) {
    return (
      <span className={cx("mt-1", chip, "bg-surface-2 text-ink-muted")}>
        <Icon name="snow" className={icon} />
        From the freezer
      </span>
    );
  }
  if (entry.leftoversOf) {
    return (
      <span className={cx("mt-1", chip, "bg-surface-2 text-ink-muted")}>
        <Icon name="leftovers" className={icon} strokeWidth={2.5} />
        <span className="min-w-0">Leftovers from {mealLabel(entry.leftoversOf, plan.id, besides)}</span>
      </span>
    );
  }
  const left = unplanned(entry, plan.people);
  if (entry.leftoversTo.length === 0 && !entry.frozen && left === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {entry.leftoversTo.map((meal) => (
        <span key={meal.entryId} className={cx(chip, "border border-line text-ink-muted")}>
          <Icon name="check" className={icon} strokeWidth={2.5} />
          <span className="min-w-0">{leftoversFor(meal, plan.id, besides)}</span>
        </span>
      ))}
      {entry.frozen && (
        <span className={cx(chip, "border border-line text-ink-muted")}>
          <Icon name="snow" className={icon} />
          {frozenLabel(entry.frozen, today)}
        </span>
      )}
      {left !== 0 && (
        <span className={cx(chip, "bg-warning-soft text-warning")}>{left > 0 ? leftOver(left) : overPlanned(left)}</span>
      )}
    </span>
  );
}

function categoryOfEntry(entry: PlanEntry) {
  return categoryOf(browsingCategory(entry.recipe.proteinType, entry.recipe.dietary as DietaryFlag[]));
}

/** The category colour down a recipe's left edge: one colour, or meat above fish. */
function CategoryBar({ entry }: { entry: PlanEntry }) {
  return (
    <span className="w-1 self-stretch flex flex-col rounded-full overflow-hidden" aria-hidden="true">
      {categoryDotClasses(categoryOfEntry(entry)).map((dot) => (
        <span key={dot} className={cx("flex-1", dot)} />
      ))}
    </span>
  );
}

type GridProps = { plan: BoardPlan; days: Day[]; today: string; onOpen: (entryId: string) => void };

/**
 * From md up (design M to P): days across, meals down, in blocks of a week
 * stacked down the page so nothing scrolls sideways. An upright tablet is too
 * narrow for seven days, so there it's four to a block.
 */
function PlanGridView(props: GridProps) {
  // Meals brought in with "Add a row", until the plan is next opened.
  const [added, setAdded] = useState<Slot[]>([]);
  const onAdd = (slot: Slot) => setAdded((slots) => [...slots, slot]);
  return (
    <>
      <div className="lg:hidden">
        <PlanBlocks {...props} perBlock={4} added={added} onAdd={onAdd} />
      </div>
      <div className="hidden lg:block">
        <PlanBlocks {...props} perBlock={7} added={added} onAdd={onAdd} />
      </div>
    </>
  );
}

/**
 * The meals a block has rows for: those planned in it and those added. With
 * nothing planned in it, the meals the rest of the plan uses, or dinner.
 */
function rowsFor(block: Day[], days: Day[], added: Slot[]): Slot[] {
  const planned = (some: Day[]) => SLOTS.filter((slot) => some.some((day) => day.entries.some((e) => e.slot === slot)));
  const own = planned(block);
  const usual = own.length > 0 ? own : planned(days);
  const rows = usual.length > 0 ? usual : (["dinner"] as Slot[]);
  return SLOTS.filter((slot) => rows.includes(slot) || added.includes(slot));
}

function PlanBlocks({
  plan,
  days,
  today,
  onOpen,
  perBlock,
  added,
  onAdd,
}: GridProps & { perBlock: 4 | 7; added: Slot[]; onAdd: (slot: Slot) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const blocks = Array.from({ length: Math.ceil(days.length / perBlock) }, (_, i) => {
    const block = days.slice(i * perBlock, (i + 1) * perBlock);
    return { days: block, rows: rowsFor(block, days, added) };
  });
  const missing = SLOTS.filter((slot) => blocks.some(({ rows }) => !rows.includes(slot)));

  function addRow(slot: Slot) {
    // The button goes once its row is there, so move on to the new row's first
    // "+", in the first block that didn't already have the meal.
    const day = blocks.find(({ rows }) => !rows.includes(slot))?.days[0].dayIndex;
    flushSync(() => onAdd(slot));
    container.current?.querySelector<HTMLElement>(`[data-add="${slot}-${day}"]`)?.focus();
  }

  return (
    <div ref={container} className="mt-3 px-6 pb-6">
      {missing.length > 0 && (
        <div role="group" aria-label="Add a row" className="mb-3 flex items-center justify-end gap-1.5">
          <span aria-hidden="true" className="mr-1 text-sm text-ink-muted">
            Add a row
          </span>
          {missing.map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => addRow(slot)}
              className={cx(
                "h-11 px-3 rounded-full border border-dashed border-line text-[13px] font-medium text-ink-muted",
                "inline-flex items-center gap-1 hover:border-primary hover:text-primary",
                focus,
              )}
            >
              <Icon name="plus" className="size-3.5 shrink-0" />
              {slotLabels[slot]}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-8">
        {blocks.map((block) => (
          <PlanBlock
            key={block.days[0].date}
            plan={plan}
            days={block.days}
            rows={block.rows}
            today={today}
            onOpen={onOpen}
            // With nothing planned at all there's nothing to add up (design P).
            totals={days.some((day) => day.entries.length > 0)}
            columns={perBlock === 7 ? "grid-cols-7" : "grid-cols-4"}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A week of the grid. It's a table to screen readers, laid out as CSS grids:
 * a meal's name spans the line above its row, and everything in a row is as
 * tall as its tallest.
 */
function PlanBlock({
  plan,
  days,
  rows,
  today,
  onOpen,
  totals,
  columns,
}: GridProps & { rows: Slot[]; totals: boolean; columns: string }) {
  const row = cx("grid gap-x-1.5", columns);
  return (
    <div
      role="table"
      aria-label={`${formatDay(days[0].date)} to ${formatDay(days[days.length - 1].date)}`}
      className="text-sm"
    >
      <div role="row" className={row}>
        <span role="columnheader" className="sr-only">
          Meal
        </span>
        {days.map((day) => (
          <div
            key={day.date}
            role="columnheader"
            className={cx("px-1 font-semibold", day.entries.length === 0 && "text-ink-subtle")}
          >
            {formatDay(day.date).split(" ").slice(0, 2).join(" ")}
            {day.date === today && (
              <span className="ml-1 h-5 px-1.5 rounded-full bg-primary-soft text-primary text-xs inline-flex items-center">
                Today
              </span>
            )}
          </div>
        ))}
      </div>
      {rows.map((slot, i) => {
        const planned = days.some((day) => day.entries.some((e) => e.slot === slot));
        return (
          <div key={slot} role="row" className={cx(row, i > 0 && "mt-2")}>
            <div
              role="rowheader"
              className="col-span-full px-1 min-h-7 flex items-center text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              {slotLabels[slot]}
            </div>
            {days.map((day) => (
              <PlanCell key={day.date} plan={plan} day={day} slot={slot} today={today} onOpen={onOpen} rowPlanned={planned} />
            ))}
          </div>
        );
      })}
      {totals && (
        <div role="row" className={cx(row, "mt-1 border-t border-line")}>
          <span role="rowheader" className="sr-only">
            Each person
          </span>
          {days.map(({ date, totals }) => (
            <div key={date} role="cell" className="pt-2 px-1">
              {totals ? <TotalsCell totals={totals} /> : <span className="text-xs text-ink-subtle">Nothing planned</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A day's meal: a "+" when it's empty, or its recipes and a small "+" for another. */
function PlanCell({
  plan,
  day,
  slot,
  today,
  onOpen,
  rowPlanned,
}: {
  plan: BoardPlan;
  day: Day;
  slot: Slot;
  today: string;
  onOpen: (entryId: string) => void;
  /** Whether the row has recipes, so an empty box lines up with them. */
  rowPlanned: boolean;
}) {
  const entries = day.entries.filter((e) => e.slot === slot);
  const empty = entries.length === 0;
  return (
    <div role="cell" className="min-w-0 flex flex-col gap-1">
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => onOpen(entry.id)}
          className={cx(
            "flex-1 w-full flex gap-2 rounded-lg bg-surface border border-line p-2 text-left hover:bg-surface-2",
            focus,
          )}
        >
          <CategoryBar entry={entry} />
          <span className="flex-1 min-w-0">
            <span className="block font-semibold leading-tight wrap-break-word">{entry.recipe.name}</span>
            <span className="sr-only">{categoryLabels[categoryOfEntry(entry)]}</span>
            <span className="block text-xs text-ink-muted mt-1 tabular-nums">
              {formatPortions(entry.portionsPerPerson)} · {kcal(entryNutrition(entry))}
            </span>
            <LeftoverBadges plan={plan} entry={entry} today={today} compact />
          </span>
        </button>
      ))}
      <Link
        href={addHref(plan.id, day.dayIndex, slot)}
        aria-label={`Add ${slot}, ${formatDay(day.date)}`}
        data-add={`${slot}-${day.dayIndex}`}
        className={cx(
          "rounded-lg grid place-items-center text-ink-subtle hover:text-primary",
          empty ? "flex-1 min-h-20 border border-dashed border-line hover:border-primary" : "h-11 hover:bg-surface-2",
          // The height of the small "+" beside it, and its gap.
          empty && rowPlanned && "mb-12",
          focus,
        )}
      >
        <Icon name="plus" className={empty ? "size-5" : "size-4"} />
      </Link>
    </div>
  );
}

/** A day's totals along the bottom of the grid: "672 kcal / P 29 C 83 F 23". */
function TotalsCell({ totals }: { totals: Totals }) {
  const e = totals.estimated;
  const n = (v: number) => approx(whole(v), e);
  return (
    <div className={cx("tabular-nums", e && "text-ink-muted")}>
      <b>{n(totals.kcal)}</b> <span className={cx("text-xs", !e && "text-ink-muted")}>kcal</span>
      <p className={cx("text-xs flex flex-wrap gap-x-2", !e && "text-ink-muted")}>
        <span className="whitespace-nowrap">P {n(totals.proteinG)}</span>{" "}
        <span className="whitespace-nowrap">C {n(totals.carbsG)}</span>{" "}
        <span className="whitespace-nowrap">F {n(totals.fatG)}</span>
      </p>
    </div>
  );
}
