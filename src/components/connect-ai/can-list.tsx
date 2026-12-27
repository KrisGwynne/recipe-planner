import type { ReactNode } from "react";
import { Icon } from "@/components/icon";

/** A list of what an AI app can (ticks) or never can (crosses) do (Connect your AI design C and E). */
export function CanList({ can, children }: { can: boolean; children: ReactNode[] }) {
  return (
    <ul className={can ? "mt-2 space-y-2" : "mt-2 space-y-2 text-ink-muted"}>
      {children.map((item, i) => (
        <li key={i} className="flex gap-2">
          <Icon name={can ? "check" : "x"} className={can ? "size-5 shrink-0 text-veg" : "size-5 shrink-0"} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
