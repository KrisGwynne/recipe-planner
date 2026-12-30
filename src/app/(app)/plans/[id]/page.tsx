import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Icon } from "@/components/icon";
import { getPlan, hasWeeklyShop, nextPlan, requireHousehold } from "@/data";
import { planAverage } from "@/plans/nutrition";
import { addDays, formatRange, planEnd, today } from "@/plans/plan";
import { PlanAverage } from "./plan-average";
import { PlanBoard } from "./plan-board";
import { PlanMenu } from "./plan-menu";

type Props = { params: Promise<{ id: string }> };

// A meal plan (designs/src/meal-plans.html, D and I). Found by id within the
// household, so another household's plan is a 404. PP-170 shows the days and
// what's in them; PP-171 fills them (PlanBoard); PP-172 adds the totals.
const findPlan = cache(async (id: string) => {
  const { ctx } = await requireHousehold();
  return getPlan(ctx, id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const plan = await findPlan((await params).id);
  return { title: plan?.name ?? "Meal plan" };
}

export default async function PlanPage({ params }: Props) {
  const { id } = await params;
  const plan = await findPlan(id);
  if (!plan) notFound();
  // For planning leftovers next week (leftovers design C).
  const { ctx } = await requireHousehold();
  const [next, weeklyShop] = await Promise.all([nextPlan(ctx, plan.id), hasWeeklyShop(ctx)]);
  // The weekly shop is on the list before any meals are (shopping design O).
  const hasShopping = plan.entries.length > 0 || weeklyShop;
  const todayDate = today();
  const average = planAverage(plan.entries, plan.days);

  const mealsByDay = Array.from({ length: plan.days }, (_, day) =>
    new Set(plan.entries.filter((e) => e.dayIndex === day).map((e) => e.slot)).size,
  );

  // Leftovers meals in other plans eating from each day's cooks, for the edit and delete warnings.
  const leftoversElsewhere = Array.from({ length: plan.days }, (_, day) =>
    plan.entries
      .filter((e) => e.dayIndex === day)
      .reduce((sum, e) => sum + e.leftoversTo.filter((m) => m.planId !== plan.id).length, 0),
  );

  // Servings from each day's cooks still to go in the freezer, and meals in other plans eating from them, for the same warnings.
  const freezing = Array.from({ length: plan.days }, (_, day) => {
    const goingIn = plan.entries.flatMap((e) => (e.dayIndex === day && e.frozen && e.frozen.frozenOn > todayDate ? [e.frozen] : []));
    return {
      servings: goingIn.reduce((sum, f) => sum + f.servings, 0),
      mealsElsewhere: goingIn.reduce((sum, f) => sum + f.meals.filter((m) => m.planId !== plan.id).length, 0),
    };
  });

  return (
    <main className="mx-auto max-w-xl pb-6 md:max-w-none">
      <div className="px-3 pt-3 flex items-center gap-1 md:pt-6">
        <Link
          href="/plans"
          aria-label="Back to plans"
          className="size-11 shrink-0 rounded-full grid place-items-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="arrow-left" className="size-6" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-[22px] leading-7 font-semibold truncate">{plan.name}</h1>
          <p className="text-sm text-ink-muted">
            {formatRange(plan)} · {plan.people === 1 ? "1 person" : `${plan.people} people`}
          </p>
        </div>
        {average && (
          <div className="hidden md:block ml-3">
            <PlanAverage planId={plan.id} average={average} wide />
          </div>
        )}
        {hasShopping && (
          <Link
            href={`/plans/${plan.id}/shopping`}
            className="hidden lg:inline-flex shrink-0 ml-2 h-11 px-4 items-center gap-2 rounded-control border border-line bg-surface font-semibold hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="cart" className="size-5" />
            Shopping list
          </Link>
        )}
        <PlanMenu
          plan={{ id: plan.id, name: plan.name, startDate: plan.startDate, days: plan.days, people: plan.people }}
          mealsByDay={mealsByDay}
          leftoversElsewhere={leftoversElsewhere}
          freezing={freezing}
          copyStart={addDays(planEnd(plan), 1)}
          today={todayDate}
        />
      </div>

      {average && (
        <div className="px-5 pt-3 md:hidden">
          <PlanAverage planId={plan.id} average={average} />
        </div>
      )}

      {hasShopping && (
        <div className="px-5 pt-2 lg:hidden">
          <Link
            href={`/plans/${plan.id}/shopping`}
            className="flex items-center gap-3 min-h-12 rounded-card bg-surface border border-line px-4 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon name="cart" className="size-5" />
            <span className="flex-1 font-semibold">Shopping list</span>
            <Icon name="chevron-right" className="size-5 text-ink-subtle" />
          </Link>
        </div>
      )}

      <PlanBoard
        plan={{ id: plan.id, name: plan.name, startDate: plan.startDate, days: plan.days, people: plan.people }}
        next={next}
        entries={plan.entries}
        today={todayDate}
      />
    </main>
  );
}
