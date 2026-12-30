"use client";

import { startTransition, useOptimistic, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Icon, type IconName } from "@/components/icon";
import { ActiveFilterChip } from "@/components/ui/chip";
import { Page } from "@/components/page";
import { RecipeCard, RecipeRow } from "@/components/ui/recipe-card";
import { FilterSections } from "@/components/recipe/filter-sections";
import {
  FilterSheet,
  NothingMatches,
  SearchBar,
  SortSheet,
  useLibraryState,
} from "@/components/recipe/library-controls";
import { useToast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import {
  SORTS,
  activeFilters,
  applyState,
  facets,
  matchedIngredient,
  noFilters,
  searchWords,
  type LibraryRecipe,
  type SortKey,
} from "@/recipes/library-filter";
import { photoSrc } from "@/photos/photo";
import { toRecipeSummary } from "@/recipes/summary";
import { setFavouriteAction } from "./actions";
import { panelCookie, viewCookie, type FilterPanel, type LibraryView } from "./view";

const emphasis: Partial<Record<SortKey, "time" | "kcal" | "protein">> = {
  quickest: "time",
  calories: "kcal",
  protein: "protein",
};

/**
 * What shows when the filter panel is open, hidden, or not chosen yet: then it's
 * open from 1440px, so it starts hidden on every iPad. Done in CSS so the server
 * renders it right first time. Below `lg` there's never a panel.
 */
const panelClasses: Record<FilterPanel | "unset", { panel: string; button: string; columns: string }> = {
  open: { panel: "hidden lg:block", button: "lg:hidden", columns: "xl:grid-cols-3" },
  hidden: { panel: "hidden", button: "", columns: "lg:grid-cols-3" },
  unset: { panel: "hidden min-[90rem]:block", button: "min-[90rem]:hidden", columns: "lg:grid-cols-3" },
};

/**
 * The library (designs/src/library.html A to K): search, filters, sort and
 * the card or list view. Everything is worked out here from the household's
 * recipes, so results and counts change as you type or tick. The state is in
 * the URL: filters and sort add history entries, typing replaces the entry.
 */
export function RecipeLibrary({
  recipes,
  initialView,
  initialPanel,
}: {
  recipes: LibraryRecipe[];
  initialView: LibraryView;
  initialPanel?: FilterPanel;
}) {
  const { state, go, setFilters, search } = useLibraryState();
  const [view, setView] = useState(initialView);
  const [panel, setPanel] = useState(initialPanel);
  const hideButton = useRef<HTMLButtonElement>(null);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const classes = panelClasses[panel ?? "unset"];
  const [sheet, setSheet] = useState<"filters" | "sort" | null>(null);

  const { q } = state;
  const words = searchWords(q);
  const results = applyState(recipes, state);
  const chips = activeFilters(state.filters);
  const filtering = chips.length > 0 || words.length > 0;

  function chooseView(next: LibraryView) {
    setView(next);
    document.cookie = viewCookie(next);
  }

  // The button that was pressed disappears, so focus moves to the one that undoes it.
  function choosePanel(next: FilterPanel) {
    flushSync(() => setPanel(next));
    document.cookie = panelCookie(next);
    (next === "open" ? hideButton : filtersButton).current?.focus();
  }

  function openFilters() {
    // Tailwind's `lg`: wide enough for the panel.
    if (window.matchMedia("(min-width: 64rem)").matches) choosePanel("open");
    else setSheet("filters");
  }

  const count = filtering
    ? `${results.length} of ${recipes.length}`
    : recipes.length === 1
      ? "1 recipe"
      : `${recipes.length} recipes`;

  return (
    <Page title="Recipes" aside={<span className="tabular-nums">{count}</span>}>
      <div className="lg:flex lg:gap-8">
        {/* Wider screens: the filters sit in a panel, which can be hidden, and apply straight away. */}
        <aside aria-label="Filters" className={cx("w-72 shrink-0", classes.panel)}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">Filters</h2>
            <button
              ref={hideButton}
              type="button"
              aria-label="Hide filters"
              title="Hide filters"
              onClick={() => choosePanel("hidden")}
              className="size-11 -my-2 -mr-3 rounded-full grid place-items-center text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="panel-close" className="size-5" />
            </button>
          </div>
          <FilterSections filters={state.filters} facets={facets(recipes, state)} onChange={setFilters} />
        </aside>

        <div className="flex-1 min-w-0">
          <SearchBar
            q={q}
            onSearch={search}
            filterCount={chips.length}
            onFilters={openFilters}
            filtersClassName={classes.button}
            filtersRef={filtersButton}
          />

          {chips.length > 0 && (
            <div className="mt-3 flex gap-2 overflow-x-auto -mx-5 px-5 md:mx-0 md:px-0 md:flex-wrap">
              {chips.map((chip) => (
                <ActiveFilterChip key={chip.key} label={chip.label} onRemove={() => setFilters(chip.remove(state.filters))} />
              ))}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSheet("sort")}
              aria-label={`Sort: ${SORTS.find((s) => s.key === state.sort)?.label}`}
              className="h-11 -ml-1 px-1 inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink rounded-control focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Icon name="sort" className="size-4" />
              {SORTS.find((s) => s.key === state.sort)?.label}
              <Icon name="chevron-down" className="size-4" />
            </button>
            <div role="group" aria-label="View" className="flex rounded-full bg-surface-2 p-0.5">
              <ViewButton label="Cards" icon="grid" pressed={view === "cards"} onClick={() => chooseView("cards")} />
              <ViewButton label="List" icon="list" pressed={view === "list"} onClick={() => chooseView("list")} />
            </div>
          </div>

          {words.length > 0 && results.length > 0 && (
            <p className="mt-2 text-sm text-ink-muted" role="status">
              <b className="text-ink">{results.length === 1 ? "1 recipe" : `${results.length} recipes`}</b> match &ldquo;
              {q.trim()}&rdquo;
            </p>
          )}

          {results.length === 0 ? (
            <NothingMatches
              recipes={recipes}
              state={state}
              onFilters={setFilters}
              onClearSearch={() => search("")}
            />
          ) : (
            <Results recipes={results} words={words} view={view} sort={state.sort} columns={classes.columns} />
          )}

          {filtering && results.length > 0 && (
            <p className="mt-6 text-center text-sm text-ink-muted">
              That&apos;s everything that matches.
              <br />
              <button
                type="button"
                onClick={() => go({ ...state, filters: noFilters(), q: "" })}
                className="mt-1 font-semibold text-primary"
              >
                {chips.length > 0 ? "Clear filters" : "Clear search"}
              </button>
            </p>
          )}
        </div>
      </div>

      {sheet === "filters" && (
        <FilterSheet recipes={recipes} state={state} onApply={setFilters} onClose={() => setSheet(null)} />
      )}
      {sheet === "sort" && <SortSheet state={state} onSort={(next) => go(next)} onClose={() => setSheet(null)} />}
    </Page>
  );
}

function Results({
  recipes,
  words,
  view,
  sort,
  columns,
}: {
  recipes: LibraryRecipe[];
  words: string[];
  view: LibraryView;
  sort: SortKey;
  /** The card grid's columns on wide screens. */
  columns: string;
}) {
  const toast = useToast();
  // A tapped heart changes at once; the saved value replaces it when the page refreshes.
  const [favourites, setOptimistic] = useOptimistic(
    new Map(recipes.map((r) => [r.id, r.favourite])),
    (current, [id, favourite]: [string, boolean]) => new Map(current).set(id, favourite),
  );

  function toggleFavourite(id: string) {
    const favourite = !favourites.get(id);
    startTransition(async () => {
      setOptimistic([id, favourite]);
      if (!(await setFavouriteAction(id, favourite))) toast("Couldn't save that. Try again.");
    });
  }

  const summaries = recipes.map((r) => ({
    ...toRecipeSummary(r),
    id: r.id,
    photo: r.photo ? photoSrc(r.id, r.photo, "small") : undefined,
    favourite: favourites.get(r.id) ?? false,
    highlight: words,
    matchedIngredient: matchedIngredient(r, words),
  }));
  return view === "cards" ? (
    <ul className={cx("mt-3 grid gap-3 md:grid-cols-2 md:gap-4", columns)}>
      {summaries.map((recipe) => (
        <li key={recipe.href}>
          <RecipeCard
            recipe={recipe}
            favourite={recipe.favourite}
            onToggleFavourite={() => toggleFavourite(recipe.id)}
          />
        </li>
      ))}
    </ul>
  ) : (
    <ul className="mt-3 rounded-card bg-surface border border-line divide-y divide-line overflow-hidden">
      {summaries.map((recipe) => (
        <li key={recipe.href}>
          <RecipeRow recipe={recipe} emphasis={emphasis[sort]} />
        </li>
      ))}
    </ul>
  );
}

/** 36px to look at, as in the design, with a 44px tap area. */
function ViewButton({
  label,
  icon,
  pressed,
  onClick,
}: {
  label: string;
  icon: IconName;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        "relative size-9 rounded-full grid place-items-center after:absolute after:-inset-1",
        "focus-visible:outline-2 focus-visible:outline-primary",
        pressed ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink",
      )}
    >
      <Icon name={icon} className="size-[18px]" />
    </button>
  );
}

