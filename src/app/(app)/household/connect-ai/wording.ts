import type { Connection } from "@/data";

// How a connection is described (designs/src/connect-ai.html, A and D). Built
// on the server, so the page and the browser can't disagree about "today".

const DAY = 24 * 60 * 60 * 1000;

const expired = ({ expiresAt }: Pick<Connection, "expiresAt">, now: Date) => expiresAt !== undefined && expiresAt <= now;

/** The second line of the Household tab's row. */
export function connectedLine(connections: Connection[], now = new Date()): string {
  const working = connections.filter((c) => !expired(c, now));
  if (working.length === 0) return "Let Claude add recipes for you.";
  return working.length === 1 ? `${working[0].name} is connected` : `${working.length} apps connected`;
}

export type ConnectionRow = {
  id: string;
  kind: "app" | "key";
  name: string;
  /** "Reads and adds recipes · key ending x7Qa" */
  what: string;
  /** "Last used today" */
  when: string;
  expired: boolean;
};

export function connectionRow(connection: Connection, now = new Date()): ConnectionRow {
  const { id, kind, name, canWrite, keyHint, lastUsedAt, expiresAt } = connection;
  const isExpired = expired(connection, now);
  const used = lastUsedAt ? `Last used ${ago(lastUsedAt, now)}` : "Not used yet";
  return {
    id,
    kind,
    name,
    what: (canWrite ? "Reads and adds recipes" : "Reads recipes") + (keyHint ? ` · key ending ${keyHint}` : ""),
    when: expiresAt && !isExpired ? `${used} · stops working ${date(expiresAt)}` : used,
    expired: isExpired,
  };
}

function ago(then: Date, now: Date): string {
  const days = Math.floor((now.getTime() - then.getTime()) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return days < 60 ? `${Math.floor(days / 7)} weeks ago` : `${Math.floor(days / 30)} months ago`;
}

const date = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }).format(value);
