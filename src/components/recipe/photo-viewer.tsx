"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icon";

/**
 * Whether the photo is open. Opening it adds a step to the browser's history,
 * so the phone's Back closes it instead of leaving the recipe. Every other
 * way of closing it goes back too, so that step never stays behind.
 */
export function usePhotoViewer() {
  const [isOpen, setOpen] = useState(false);
  const closing = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const closed = () => setOpen(false);
    window.addEventListener("popstate", closed);
    return () => window.removeEventListener("popstate", closed);
  }, [isOpen]);

  return {
    isOpen,
    open() {
      if (isOpen) return;
      closing.current = false;
      window.history.pushState(null, "");
      setOpen(true);
    },
    close() {
      // Going back takes a moment. A second tap must not go back twice, off the recipe.
      if (closing.current) return;
      closing.current = true;
      window.history.back();
    },
  };
}

/** The whole photo, over the page (photos design P to R). Dark in both themes. */
export function PhotoViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    button.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      // The cross is the only thing to reach, so Tab stays on it, not the page behind.
      if (e.key === "Tab") e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Photo of ${name}`} onClick={onClose} className="scheme-dark fixed inset-0 z-50 bg-bg text-ink md:p-6">
      <div className="relative size-full">
        <Image src={src} alt={`Photo of ${name}`} fill unoptimized loading="eager" className="object-contain" />
      </div>
      {/* A click on it is a click on the dialog, which closes it. */}
      <button
        ref={button}
        type="button"
        aria-label="Close"
        className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 md:top-4 md:right-4 size-11 rounded-full grid place-items-center bg-surface shadow-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="x" className="size-6" />
      </button>
    </div>,
    document.body,
  );
}
