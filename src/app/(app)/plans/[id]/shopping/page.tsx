import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Icon } from "@/components/icon";
import { buttonClasses } from "@/components/ui/button";
import { getShoppingList, requireHousehold } from "@/data";
import { formatRange } from "@/plans/plan";
import { ShoppingList } from "./shopping-list";

type Props = { params: Promise<{ id: string }> };

// A plan's shopping list (designs/src/shopping.html; PP-187, PP-381). Found by id
// within the household, so another household's plan is a 404.
const findList = cache(async (id: string) => {
  const { ctx } = await requireHousehold();
  return getShoppingList(ctx, id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const list = await findList((await params).id);
  return { title: list ? `Shopping list · ${list.plan.name}` : "Shopping list" };
}

export default async function ShoppingListPage({ params }: Props) {
  const list = await findList((await params).id);
  if (!list) notFound();
  const { plan, sections, leftOut, hasWeekly, offerWeekly } = list;

  return (
    <main className="mx-auto max-w-xl pb-6 md:max-w-5xl">
      <div className="px-3 pt-3 flex items-center gap-1 md:pt-6">
        <Link
          href={`/plans/${plan.id}`}
          aria-label="Back to the plan"
          className="size-11 shrink-0 rounded-full grid place-items-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="arrow-left" className="size-6" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-[22px] leading-7 font-semibold">Shopping list</h1>
          <p className="text-sm text-ink-muted truncate">
            {plan.name} · {formatRange(plan)}
          </p>
        </div>
      </div>

      {sections.length > 0 || leftOut.length > 0 ? (
        <ShoppingList planId={plan.id} sections={sections} leftOut={leftOut} offerWeekly={offerWeekly} />
      ) : (
        <div className="mx-auto max-w-sm px-8 pt-20 text-center">
          <span className="mx-auto size-16 rounded-full bg-surface-2 grid place-items-center">
            <Icon name="cart" className="size-8" />
          </span>
          <p className="font-display text-[22px] font-semibold mt-5">Nothing to buy yet</p>
          <p className="text-ink-muted mt-2">
            Add recipes to the plan and their ingredients appear here. Leftovers and meals from the freezer don&apos;t need any.
          </p>
          <Link href={`/plans/${plan.id}`} className={buttonClasses("primary", "mt-6 w-full")}>
            Back to the plan
          </Link>
          {!hasWeekly && (
            <Link href={`/plans/weekly-shop?from=${plan.id}`} className={buttonClasses("secondary", "mt-3 w-full")}>
              Set up a weekly shop
            </Link>
          )}
        </div>
      )}
    </main>
  );
}
