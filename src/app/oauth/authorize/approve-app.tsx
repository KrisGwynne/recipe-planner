"use client";

import { useState } from "react";
import { CanList } from "@/components/connect-ai/can-list";
import { WriteSwitch } from "@/components/connect-ai/write-switch";
import { Icon } from "@/components/icon";
import { buttonClasses } from "@/components/ui/button";
import type { AuthorizeParams } from "@/mcp/oauth/authorize";
import { approveAppAction } from "./actions";

/** Letting an AI app in (designs/src/connect-ai.html E). */
export function ApproveApp({
  params,
  appName,
  householdName,
  email,
  returnsTo,
  mayWrite,
  cancelUrl,
}: {
  params: AuthorizeParams;
  appName: string;
  householdName: string;
  email: string;
  /** "claude.ai": unlike the name, an app can't choose this. */
  returnsTo: string;
  mayWrite: boolean;
  cancelUrl: string;
}) {
  const [canWrite, setCanWrite] = useState(mayWrite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function allow() {
    setBusy(true);
    setError(null);
    const result = await approveAppAction({ params, canWrite }).catch(() => ({ error: "Couldn't connect it. Try again." }));
    // Stays busy while the browser goes back to the app.
    if ("returnUrl" in result) return window.location.assign(result.returnUrl);
    setBusy(false);
    setError(result.error);
  }

  return (
    <main className="mx-auto max-w-md min-h-dvh flex flex-col md:justify-center">
      <div className="flex-1 md:flex-none px-5 pt-6 pb-6">
        <span className="size-12 rounded-full bg-primary-soft text-primary grid place-items-center">
          <Icon name="plug" className="size-6" />
        </span>
        <h1 className="mt-3 font-display text-[26px] leading-8 font-semibold break-words">
          Let {appName} into {householdName}?
        </h1>
        <p className="mt-2 text-ink-muted break-words">
          You&apos;re signed in as <b className="font-semibold text-ink">{email}</b>. Next you&apos;ll go to{" "}
          <b className="font-semibold text-ink">{returnsTo}</b>. Only say yes if you just asked to connect it.
        </p>
        {mayWrite && (
          <div className="mt-5">
            <WriteSwitch checked={canWrite} onChange={setCanWrite} disabled={busy} />
          </div>
        )}
        <div className="mt-4 rounded-card bg-surface border border-line p-4 text-sm">
          <h2 className="font-semibold">It will see</h2>
          <CanList can>{["Your household's recipes, with their favourites, ratings and when they were last cooked"]}</CanList>
          <h2 className="mt-4 font-semibold">Never</h2>
          <CanList can={false}>{["Delete anything", "Your notes, meal plans or freezer", "Who's in your household, or anyone's email"]}</CanList>
          <p className="mt-4 border-t border-line pt-4 text-ink-muted">What it reads goes to the company behind it, under its terms.</p>
        </div>
      </div>
      <div className="sticky bottom-0 md:static border-t border-line md:border-0 bg-surface md:bg-transparent px-5 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="mb-3 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <button type="button" disabled={busy} onClick={allow} className={buttonClasses("primary", "w-full")}>
          Allow
        </button>
        <a
          href={cancelUrl}
          className="mt-1 w-full h-12 rounded-control font-semibold flex items-center justify-center hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
        >
          Cancel
        </a>
      </div>
    </main>
  );
}
