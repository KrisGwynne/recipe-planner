"use client";

import Image from "next/image";
import { useState, type RefObject } from "react";
import { cx } from "@/lib/cx";
import { PHOTO_TYPES } from "@/photos/photo";
import type { AddingPhoto } from "./use-add-photo";

// The pieces of a recipe's photo that more than one screen uses (photos design).

/**
 * A small, square photo beside a recipe's name, which says what it is, so it
 * has no description of its own. If it can't load, it isn't there.
 */
export function PhotoThumb({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return (
    <span data-photo className={cx("block relative shrink-0 overflow-hidden bg-surface-2", className)}>
      {/* Already the right size, and private: Next's image service couldn't load it. */}
      <Image src={src} alt="" fill unoptimized className="object-cover" onError={() => setFailed(src)} />
    </span>
  );
}

/** Opens the phone's own choice of camera or photo library: `ref.current.click()`. */
export function PhotoInput({ ref, onPick }: { ref: RefObject<HTMLInputElement | null>; onPick: (file: File) => void }) {
  return (
    <input
      ref={ref}
      type="file"
      accept={PHOTO_TYPES.join(",")}
      hidden
      data-testid="photo-input"
      onChange={(e) => {
        const file = e.target.files?.[0];
        // So the same photo can be chosen again after an error.
        e.target.value = "";
        if (file) onPick(file);
      }}
    />
  );
}

/** The photo being added, faded, with how far it's got (design E). */
export function PhotoProgress({ adding }: { adding: AddingPhoto }) {
  return (
    <div className="mt-4 relative rounded-card overflow-hidden bg-surface-2">
      <div className="relative h-48">
        <Image src={adding.preview} alt="" fill unoptimized className="object-cover opacity-50" />
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-surface p-3">
        <div className="flex justify-between text-sm font-medium">
          <span role="status">Adding photo…</span>
          <span className="tabular-nums">{adding.percent}%</span>
        </div>
        <div
          role="progressbar"
          aria-label="Adding photo"
          aria-valuenow={adding.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-2 h-1.5 rounded-full bg-surface-2 overflow-hidden"
        >
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${adding.percent}%` }} />
        </div>
      </div>
    </div>
  );
}
