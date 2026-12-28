"use client";

import { useId } from "react";
import { cx } from "@/lib/cx";

/** "Let it add and update recipes" (Connect your AI design E and G). */
export function WriteSwitch({ checked, onChange, disabled }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <label className="flex items-start gap-4 rounded-card bg-surface border border-line p-4 cursor-pointer">
      <span className="flex-1">
        <span id={id} className="block font-semibold">
          Let it add and update recipes
        </span>
        <span id={`${id}-about`} className="block mt-0.5 text-sm text-ink-muted">
          Updating replaces what was there. It can also add a photo to a recipe that has none. It can&apos;t delete anything.
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-describedby={`${id}-about`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 w-12 h-7 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40",
          checked ? "bg-primary" : "bg-line",
        )}
      >
        <span
          className={cx("absolute top-0.5 size-6 rounded-full bg-surface shadow-sm transition-[left]", checked ? "left-[1.375rem]" : "left-0.5")}
        />
      </button>
    </label>
  );
}
