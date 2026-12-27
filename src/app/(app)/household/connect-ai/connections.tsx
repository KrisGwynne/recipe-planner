"use client";

import { useState } from "react";
import { WriteSwitch } from "@/components/connect-ai/write-switch";
import { Icon } from "@/components/icon";
import { buttonClasses } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { createKeyAction, removeConnectionAction } from "./actions";
import type { ConnectionRow } from "./wording";

const quiet = "mt-2 w-full h-12 rounded-control font-semibold hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary";

/** What's connected (design D), each with Remove (design I). */
export function ConnectionList({ connections }: { connections: ConnectionRow[] }) {
  const toast = useToast();
  const [removing, setRemoving] = useState<ConnectionRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(connection: ConnectionRow) {
    setBusy(true);
    const removed = await removeConnectionAction(connection.id).catch(() => false);
    setBusy(false);
    setRemoving(null);
    toast(removed ? "Removed" : "Couldn't remove it. Try again.");
  }

  return (
    <>
      <ul className="mt-2 rounded-card bg-surface border border-line divide-y divide-line">
        {connections.map((c) => (
          <li key={c.id} className="flex items-center gap-3 pl-4 pr-2 min-h-16 py-3">
            <Icon name={c.kind === "app" ? "plug" : "key"} className="size-5 shrink-0 text-ink-muted" />
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-2 font-semibold">
                <span className="truncate">{c.name}</span>
                {c.expired && (
                  <span className="h-6 px-2 shrink-0 rounded-full bg-warning-soft text-warning text-xs font-semibold inline-flex items-center">
                    Expired
                  </span>
                )}
              </span>
              <span className="block text-sm text-ink-muted">{c.what}</span>
              <span className="block text-sm text-ink-subtle">{c.when}</span>
            </span>
            <button
              type="button"
              onClick={() => setRemoving(c)}
              aria-label={`Remove ${c.name}`}
              className="h-11 px-3 rounded-control text-sm font-semibold text-danger hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-primary"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      {removing && (
        <Sheet title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="text-ink-muted">
            It loses access to your recipes straight away.{" "}
            {removing.kind === "app" ? "To use it again, connect it again." : "To use it again, you'd need a new key."} It may keep
            what it has already read.
          </p>
          <button type="button" disabled={busy} onClick={() => remove(removing)} className={buttonClasses("danger", "mt-5 w-full")}>
            Remove
          </button>
          <button type="button" onClick={() => setRemoving(null)} className={quiet}>
            Cancel
          </button>
        </Sheet>
      )}
    </>
  );
}

/** Create a key (designs C, G and H). */
export function CreateKey({ full, max, nameMax }: { full: boolean; max: number; nameMax: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={full}
        onClick={() => setOpen(true)}
        className="mt-3 h-11 px-4 rounded-control border border-line bg-surface hover:bg-surface-2 font-semibold inline-flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="key" className="size-5" />
        Create a key
      </button>
      {full && <p className="mt-2 text-ink-muted">You have {max} keys, the most you can have. Remove one to create another.</p>}
      {open && <CreateKeySheet nameMax={nameMax} onClose={() => setOpen(false)} />}
    </>
  );
}

function CreateKeySheet({ nameMax, onClose }: { nameMax: number; onClose: () => void }) {
  const [name, setName] = useState("");
  const [canWrite, setCanWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const result = await createKeyAction({ name, canWrite }).catch(() => ({ error: "Couldn't create a key. Try again." }));
    setBusy(false);
    if ("key" in result) setKey(result.key);
    else setError(result.error);
  }

  if (key) {
    return (
      // Closing it by accident would lose the key, so only Done does.
      <Sheet key="created" title="Copy your key now" onClose={null}>
        <p className="text-ink-muted">
          This is the only time you&apos;ll see it. Paste it into your app, and don&apos;t share it: anyone who has it can do what your
          app can.
        </p>
        <p className="mt-4 rounded-control bg-surface-2 p-3 font-mono text-sm break-all select-all">{key}</p>
        <CopyButton text={key} label="Copy key" className={buttonClasses("primary", "mt-4 w-full")} />
        <button type="button" onClick={onClose} className={quiet}>
          Done
        </button>
      </Sheet>
    );
  }

  return (
    // Not while it's being made: that would leave a key nobody has seen.
    <Sheet title="Create a key" onClose={busy ? null : onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <p className="text-ink-muted">It works for a year, or until you remove it.</p>
        <label className="block mt-4 mb-4">
          <span className="text-sm font-medium">What&apos;s it for?</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={nameMax}
            placeholder="e.g. Claude"
            autoComplete="off"
            className="mt-1.5 w-full h-12 px-4 rounded-control bg-surface border border-line text-[17px] placeholder:text-ink-subtle focus:outline-none focus:border-2 focus:border-primary"
          />
        </label>
        <WriteSwitch checked={canWrite} onChange={setCanWrite} />
        {error && (
          <p role="alert" className="mt-4 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !name.trim()} className={buttonClasses("primary", "mt-5 w-full")}>
          Create key
        </button>
      </form>
    </Sheet>
  );
}
