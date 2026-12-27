"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { useToast } from "@/components/ui/toast";

/** How long it says "Copied", in milliseconds. */
const COPIED_MS = 3000;

/** Copies text that's shown beside it, and says "Copied" for a moment. */
export function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast("Couldn't copy. Select it and copy it by hand.");
    }
  }

  return (
    <button type="button" onClick={copy} className={className}>
      <Icon name={copied ? "check" : "copy"} className="size-5" />
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}
