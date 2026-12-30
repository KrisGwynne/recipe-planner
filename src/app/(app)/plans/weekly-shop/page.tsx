import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Icon } from "@/components/icon";
import { listWeeklyItems, requireHousehold } from "@/data";
import { WeeklyShop } from "./weekly-shop";

export const metadata: Metadata = { title: "Weekly shop" };

type Props = { searchParams: Promise<{ from?: string | string[] }> };

// What the household buys every week (designs/src/shopping.html I to K;
// PP-381). `from` is the plan whose shopping list opened it, to go back to.
export default async function WeeklyShopPage({ searchParams }: Props) {
  const { ctx } = await requireHousehold();
  const [items, { from }] = await Promise.all([listWeeklyItems(ctx), searchParams]);
  const plan = z.uuid().safeParse(from).data;

  return (
    <main className="mx-auto max-w-xl pb-6 md:max-w-5xl">
      <div className="px-3 pt-3 flex items-center gap-1 md:pt-6">
        <Link
          href={plan ? `/plans/${plan}/shopping` : "/plans"}
          aria-label={plan ? "Back to the shopping list" : "Back to plans"}
          className="size-11 shrink-0 rounded-full grid place-items-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="arrow-left" className="size-6" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-[22px] leading-7 font-semibold">Weekly shop</h1>
          <p className="text-sm text-ink-muted">On every plan&apos;s shopping list</p>
        </div>
      </div>
      <WeeklyShop items={items} />
    </main>
  );
}
