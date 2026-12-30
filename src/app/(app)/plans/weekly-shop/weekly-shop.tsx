"use client";

import { useState, useTransition } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { SECTIONS, type Aisle } from "@/plans/shopping";
import { MAX_AMOUNT, MAX_NAME, MAX_PASTE, parseItems, weeklySections, type WeeklyItem } from "@/plans/weekly-shop";
import { addWeeklyItemsAction, removeWeeklyItemAction, restoreWeeklyItemAction, updateWeeklyItemAction } from "../actions";

const NOT_SAVED = "Couldn't save that. Check your signal and try again.";
const field =
  "w-full rounded-control bg-surface-2 border border-line text-[17px] placeholder:text-ink-subtle focus:outline-2 focus:outline-primary";

/** What the household buys every week (shopping design J), or a big box to paste it all in the first time (I). */
export function WeeklyShop({ items }: { items: WeeklyItem[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((item) => item.id === openId);

  return (
    <div className="px-5 pt-4">
      <AddItems first={items.length === 0} />
      <div className="mt-5 md:columns-2 md:gap-6">
        {weeklySections(items).map((section) => (
          <section key={section.id} aria-labelledby={`weekly-${section.id}`} className="mb-5 break-inside-avoid">
            <h2 id={`weekly-${section.id}`} className="font-semibold">
              {section.title}
            </h2>
            <ul className="mt-2 rounded-card bg-surface border border-line divide-y divide-line overflow-hidden">
              {section.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(item.id)}
                    className="w-full flex items-center gap-3 px-4 py-2 min-h-12 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span className="flex-1 min-w-0 font-semibold break-words">{item.name}</span>{" "}
                    <span className="max-w-[50%] text-right text-ink-muted tabular-nums break-words">{item.amount}</span>
                    <Icon name="chevron-right" className="size-5 shrink-0 text-ink-subtle" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {open && <EditItem key={open.id} item={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function AddItems({ first }: { first: boolean }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const count = parseItems(text).length;

  function add() {
    if (busy || count === 0) return;
    start(async () => {
      const result = await addWeeklyItemsAction(text).catch(() => ({ error: NOT_SAVED }));
      if ("error" in result) return setError(result.error);
      setText("");
      setError(null);
      toast(addedMessage(result));
    });
  }

  const box = {
    value: text,
    maxLength: MAX_PASTE,
    autoComplete: "off",
    "aria-invalid": error !== null,
    "aria-describedby": error ? "weekly-add-error" : undefined,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setText(e.target.value);
      setError(null);
    },
  };
  const problem = error && (
    <p id="weekly-add-error" role="alert" className="mt-2 text-sm font-medium text-danger">
      {error}
    </p>
  );

  return (
    <form
      className="md:max-w-xl"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      {first ? (
        <>
          <label className="block">
            <span className="font-semibold">What do you buy every week?</span>
            <textarea {...box} rows={6} placeholder={"Bread\nMilk\nJuice"} className={cx(field, "mt-1.5 block p-3")} />
          </label>
          <p className="mt-1 text-sm text-ink-muted">One on each line. You can paste a whole list.</p>
          {problem}
          <Button type="submit" className="mt-4 w-full" disabled={busy || count === 0}>
            {busy ? "Adding…" : count === 0 ? "Add items" : `Add ${count} ${count === 1 ? "item" : "items"}`}
          </Button>
        </>
      ) : (
        <>
          <div className="flex items-start gap-2">
            {/* A textarea, since a one-line input would run a pasted list together. */}
            <textarea
              {...box}
              aria-label="Add items"
              rows={1}
              placeholder="Add an item or paste a list"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                add();
              }}
              className={cx(field, "flex-1 min-w-0 min-h-12 max-h-60 px-4 py-2.5 resize-none field-sizing-content")}
            />
            <Button type="submit" className="px-4" disabled={busy || count === 0}>
              Add
            </Button>
          </div>
          {problem}
        </>
      )}
    </form>
  );
}

function addedMessage({ added, already }: { added: number; already: number }): string {
  if (added === 0) return already === 1 ? "That's already on your weekly shop" : "They're all on your weekly shop already";
  const message = `Added ${added} ${added === 1 ? "item" : "items"}`;
  return already > 0 ? `${message}. ${already} already there` : message;
}

/** Changing or removing an item (design K). */
function EditItem({ item, onClose }: { item: WeeklyItem; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(item.name);
  const [amount, setAmount] = useState(item.amount);
  const [aisle, setAisle] = useState<Aisle>(item.aisle);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function save() {
    start(async () => {
      const problem = await updateWeeklyItemAction(item.id, { name, amount, aisle }).catch(() => NOT_SAVED);
      if (problem) setError(problem);
      else onClose();
    });
  }

  function remove() {
    start(async () => {
      const removed = await removeWeeklyItemAction(item.id).catch(() => false);
      if (!removed) return setError(NOT_SAVED);
      onClose();
      toast(`${item.name} removed`, {
        undo: async () => {
          const { name, amount, aisle } = item;
          const restored = await restoreWeeklyItemAction({ name, amount, aisle }).catch(() => false);
          if (!restored) toast(NOT_SAVED);
        },
      });
    });
  }

  return (
    <Sheet title={item.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="block">
          <span className="font-semibold">Item</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={MAX_NAME} autoComplete="off" className={cx(field, "mt-1.5 h-12 px-4")} />
        </label>
        <label className="mt-4 block">
          <span className="font-semibold">
            How much <span className="font-normal text-ink-muted">(optional)</span>
          </span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            maxLength={MAX_AMOUNT}
            autoComplete="off"
            placeholder="e.g. 2 loaves"
            className={cx(field, "mt-1.5 h-12 px-4")}
          />
        </label>
        <label className="mt-4 block">
          <span className="font-semibold">Section</span>
          <span className="relative mt-1.5 block">
            <select value={aisle} onChange={(e) => setAisle(e.target.value as Aisle)} className={cx(field, "h-12 pl-4 pr-11 appearance-none")}>
              {SECTIONS.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" className="absolute right-4 top-3.5 size-5 pointer-events-none" />
          </span>
        </label>
        {error && (
          <p role="alert" className="mt-4 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="mt-6 w-full" disabled={busy || name.trim() === ""}>
          Save
        </Button>
        <button
          type="button"
          disabled={busy}
          onClick={remove}
          className="mt-2 w-full h-12 rounded-control font-semibold text-danger hover:bg-danger-soft disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary"
        >
          Remove from weekly shop
        </button>
      </form>
    </Sheet>
  );
}
