"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useState } from "react";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { formatDay, meals } from "@/plans/plan";
import { isCupboard, type ShoppingItem, type ShoppingSection } from "@/plans/shopping";
import { setShoppingTickAction } from "../../actions";

const focus = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

const NONE: Readonly<Record<string, boolean>> = {};

/**
 * A plan's shopping list (shopping design B, C, D and F). Ticks show straight
 * away and are saved as they're tapped; one that can't be saved comes off
 * again with a message. Saving one, or coming back to the page, brings in the
 * rest of the household's ticks.
 */
export function ShoppingList({ planId, sections }: { planId: string; sections: ShoppingSection[] }) {
  const toast = useToast();
  const router = useRouter();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [saving, setSaving] = useOptimistic(NONE, (all, change: { key: string; ticked: boolean }) => ({
    ...all,
    [change.key]: change.ticked,
  }));
  const isTicked = (item: ShoppingItem) => saving[item.key] ?? item.ticked;

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  function tick(item: ShoppingItem, ticked: boolean) {
    startTransition(async () => {
      setSaving({ key: item.key, ticked });
      // With no signal the call itself fails, rather than returning false.
      const saved = await setShoppingTickAction(planId, item.key, ticked ? item.amounts : null).catch(() => false);
      if (!saved) toast("Couldn't save that. Check your signal and try again.");
    });
  }

  const items = sections.flatMap((section) => section.items);
  const done = items.filter(isTicked).length;
  const open = items.find((item) => item.key === openKey);

  return (
    <>
      <div className="sticky top-0 z-30 bg-bg/95 backdrop-blur px-5 pt-3 pb-3 border-b border-line">
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <p className="font-semibold tabular-nums">
            {done} of {items.length} ticked
          </p>
          <p className="text-ink-muted">Shared with your household</p>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-ink" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      </div>

      <div className="px-5 pt-4 md:columns-2 md:gap-6">
        {sections.map((section) => {
          const left = section.items.filter((item) => !isTicked(item)).length;
          const cupboard = isCupboard(section);
          return (
            <section key={section.id} aria-labelledby={`section-${section.id}`} className="mb-5 break-inside-avoid">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={`section-${section.id}`} className="font-semibold">
                  {section.title}
                </h2>
                {left === 0 ? (
                  <span className="text-sm text-veg inline-flex items-center gap-1">
                    <Icon name="check" className="size-3.5" strokeWidth={3} />
                    Done
                  </span>
                ) : (
                  <span className="text-sm text-ink-muted tabular-nums">
                    {left} {cupboard ? "to check" : "to get"}
                  </span>
                )}
              </div>
              {cupboard && <p className="mt-0.5 text-sm text-ink-muted">Only needed by the spoonful, so you may have them.</p>}
              <ul className="mt-2 rounded-card bg-surface border border-line divide-y divide-line overflow-hidden">
                {section.items.map((item) => (
                  <ItemRow
                    key={item.key}
                    item={item}
                    ticked={isTicked(item)}
                    onTick={(ticked) => tick(item, ticked)}
                    onOpen={() => setOpenKey(item.key)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {open && <ItemSheet item={open} onClose={() => setOpenKey(null)} />}
    </>
  );
}

/** A row (design B and C): all of it ticks, apart from the arrow, which opens what it's for. */
function ItemRow({
  item,
  ticked,
  onTick,
  onOpen,
}: {
  item: ShoppingItem;
  ticked: boolean;
  onTick: (ticked: boolean) => void;
  onOpen: () => void;
}) {
  const recipes = [...new Set(item.uses.map((use) => use.recipe.name))];
  const struck = ticked && "line-through";
  return (
    <li className="flex items-stretch">
      <label className={cx("flex-1 min-w-0 flex items-center gap-3 pl-4 py-2 min-h-14 cursor-pointer hover:bg-surface-2", ticked && "text-ink-subtle")}>
        <span className="relative size-6 shrink-0">
          <input
            type="checkbox"
            checked={ticked}
            onChange={(e) => onTick(e.target.checked)}
            className={cx(
              "block size-6 appearance-none rounded-md border-2 border-ink-subtle bg-surface cursor-pointer checked:bg-ink checked:border-ink",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
            )}
          />
          {ticked && <Icon name="check" className="absolute inset-1 size-4 text-bg pointer-events-none" strokeWidth={3} />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline gap-3">
            <span className={cx("flex-1 min-w-0 font-semibold leading-snug break-words", struck)}>
              {item.name}
              {item.optional && <span className={cx("text-sm font-normal", !ticked && "text-ink-muted")}> (optional)</span>}
            </span>{" "}
            <span className={cx("shrink-0 max-w-[50%] text-right font-semibold tabular-nums", struck)}>{item.amount}</span>
          </span>{" "}
          <span className={cx("flex gap-1 text-sm", !ticked && "text-ink-muted")}>
            <span className="truncate">{recipes[0]}</span>
            {recipes.length > 1 && <span className="shrink-0">+ {recipes.length - 1} more</span>}
          </span>
          {item.moreThan !== undefined && !ticked && (
            <span className="mt-1 px-2 py-1 rounded-lg bg-warning-soft text-warning text-xs font-semibold inline-block">
              {item.moreThan ? `More needed: you ticked ${item.moreThan}` : "More needed than when you ticked it"}
            </span>
          )}
        </span>
      </label>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${item.name}: what it's for`}
        className={cx("w-11 shrink-0 grid place-items-center text-ink-subtle hover:bg-surface-2", focus)}
      >
        <Icon name="chevron-right" className="size-5" />
      </button>
    </li>
  );
}

/** What an item is for (design D): each meal's own amount, what the recipe calls it and its note, opening the recipe. */
function ItemSheet({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const mealCount = new Set(item.uses.map((use) => use.entryId)).size;
  return (
    <Sheet title={item.name} onClose={onClose}>
      <p className="text-ink-muted">{[item.amount, `for ${meals(mealCount)}`].filter(Boolean).join(", ")}</p>
      <ul className="mt-4 rounded-card bg-surface border border-line divide-y divide-line overflow-hidden">
        {item.uses.map((use, index) => {
          const details = [use.calledAs && `As “${use.calledAs}”`, use.notes].filter(Boolean).join(" · ");
          return (
            <li key={index}>
              <Link
                href={`/recipes/${use.recipe.slug}?servings=${use.servings}`}
                className={cx("flex items-center gap-3 px-3 py-2.5 min-h-14 hover:bg-surface-2", focus)}
              >
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold leading-snug">{use.recipe.name}</span>
                  <span className="block text-sm text-ink-muted">
                    {formatDay(use.date)} {use.slot} · makes {use.servings}
                  </span>
                  {details && <span className="block text-sm text-ink-muted">{details}</span>}
                </span>
                <span className="max-w-[40%] text-right font-semibold tabular-nums">{use.amount || "To taste"}</span>
                <Icon name="chevron-right" className="size-5 shrink-0 text-ink-subtle" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
