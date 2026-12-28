import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";

// Limits on what one person can do in a while (PP-363). Imports have their
// own (import-limits.ts), which also says how long to wait.

const HOUR = 60 * 60;

export const RATE_LIMITS = {
  /** Making keys and letting apps in. */
  "connect-ai": { max: 20, seconds: 24 * HOUR },
  /** Messages from someone's AI apps, all of them together. */
  mcp: { max: 600, seconds: HOUR },
  /** Photos added to recipes, by hand and by AI apps. */
  photo: { max: 100, seconds: HOUR },
} as const satisfies Record<string, { max: number; seconds: number }>;

export type RateLimitName = keyof typeof RATE_LIMITS;

/**
 * Counts `uses` against the person's limit and says whether they fit. When
 * they don't, nothing is counted. One statement, so two requests at once
 * can't both slip under it.
 */
export async function withinRateLimit(userId: string, name: RateLimitName, uses = 1, limit: { max: number; seconds: number } = RATE_LIMITS[name]): Promise<boolean> {
  const count = sql`${uses}::int`;
  const max = sql`${limit.max}::int`;
  const expired = sql`${rateLimits.windowStart} <= now() - ${limit.seconds}::int * interval '1 second'`;
  const total = sql`(case when ${expired} then excluded."count" else ${rateLimits.count} + excluded."count" end)`;
  const counted = await getDb().execute(sql`
    insert into ${rateLimits} ("user_id", "name", "window_start", "count")
    select ${userId}, ${name}, now(), ${count} where ${count} <= ${max}
    on conflict ("user_id", "name") do update set
      "window_start" = case when ${expired} then now() else ${rateLimits.windowStart} end,
      "count" = ${total}
    where ${total} <= ${max}
    returning "user_id"
  `);
  return (counted as unknown as { rows: unknown[] }).rows.length > 0;
}
