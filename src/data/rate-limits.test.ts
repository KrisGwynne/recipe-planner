import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { rateLimits } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { withinRateLimit } from "./rate-limits";
import { twoHouseholds } from "./test-fixtures";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));

beforeEach(async () => {
  mocks.db = await createTestDb();
  await twoHouseholds(mocks.db);
});

const limit = { max: 5, seconds: 3600 };
const use = (user: string, uses?: number) => withinRateLimit(user, "connect-ai", uses, limit);

describe("withinRateLimit", () => {
  it("counts uses up to the limit, then refuses without counting", async () => {
    expect(await use("kris", 4)).toBe(true);
    expect(await use("kris", 2)).toBe(false);
    expect(await use("kris")).toBe(true);
    expect(await use("kris")).toBe(false);
  });

  it("refuses more at once than the limit allows", async () => {
    expect(await use("kris", 6)).toBe(false);
    expect(await use("kris", 5)).toBe(true);
  });

  it("counts each person separately", async () => {
    expect(await use("kris", 5)).toBe(true);
    expect(await use("sam", 5)).toBe(true);
  });

  it("starts again once the time is up", async () => {
    await use("kris", 5);
    await mocks.db.update(rateLimits).set({ windowStart: sql`now() - interval '61 minutes'` });
    expect(await use("kris", 5)).toBe(true);
    expect(await use("kris")).toBe(false);
  });

  it("doesn't let two requests at once both slip under", async () => {
    const results = await Promise.all([use("kris", 3), use("kris", 3)]);
    expect(results.sort()).toEqual([false, true]);
  });
});
