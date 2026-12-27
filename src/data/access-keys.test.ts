import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { accessKeys } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { MAX_ACCESS_KEYS, callerForAccessKey, createAccessKey, listAccessKeys, removeAccessKey } from "./access-keys";
import { deleteAccount, deleteHousehold, leaveHousehold, removeMember, setRole } from "./households";
import { acceptInvite, createInvite } from "./invites";
import { hashSecret } from "./secrets";
import { twoHouseholds, type TwoHouseholds } from "./test-fixtures";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));

let h: TwoHouseholds;
beforeEach(async () => {
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
});

const claude = { name: "Claude", scopes: ["read", "recipes:write"] as const };
const make = async (ctx = h.a) => (await createAccessKey(ctx, claude))!;
const rows = () => mocks.db.select().from(accessKeys);
const DAY = 24 * 60 * 60 * 1000;

describe("createAccessKey", () => {
  it("stores only a hash and the last 4 characters", async () => {
    const key = await make();
    expect(key).toMatch(/^rp_[\w-]{43}$/);
    const [row] = await rows();
    expect(row).toMatchObject({ keyHash: hashSecret(key), keyHint: key.slice(-4), userId: "kris", householdId: h.a.householdId });
    expect(JSON.stringify(row)).not.toContain(key);
    expect(JSON.stringify(await listAccessKeys(h.a))).not.toContain(row.keyHash);
  });

  it("stops at five each, and makes room when one is removed", async () => {
    for (let i = 0; i < MAX_ACCESS_KEYS; i++) await make();
    expect(await createAccessKey(h.a, claude)).toBeNull();
    expect(await createAccessKey(h.aMember, claude)).not.toBeNull();
    await removeAccessKey(h.a, (await listAccessKeys(h.a))[0].id);
    expect(await createAccessKey(h.a, claude)).not.toBeNull();
  });

  it("stops at five even when several are made at once", async () => {
    for (let i = 1; i < MAX_ACCESS_KEYS; i++) await make();
    const made = await Promise.all([1, 2, 3].map(() => createAccessKey(h.a, claude)));
    expect(made.filter(Boolean)).toHaveLength(1);
    expect(await rows()).toHaveLength(MAX_ACCESS_KEYS);
  });

  it("makes several at once when there's room", async () => {
    expect(await Promise.all([1, 2, 3, 4, 5].map(() => createAccessKey(h.a, claude)))).not.toContain(null);
  });

  it("needs a name of 1 to 40 characters, and stores nothing without one", async () => {
    for (const name of ["", "   ", "x".repeat(41)]) await expect(createAccessKey(h.a, { ...claude, name })).rejects.toThrow();
    expect(await rows()).toEqual([]);
    await createAccessKey(h.a, { ...claude, name: "  Claude " });
    expect(await listAccessKeys(h.a)).toMatchObject([{ name: "Claude" }]);
  });
});

describe("callerForAccessKey", () => {
  it("gives the person's household, role and what the key may do", async () => {
    expect(await callerForAccessKey(await make())).toEqual({ ctx: h.a, scopes: ["read", "recipes:write"] });
    expect(await callerForAccessKey(await make(h.b))).toMatchObject({ ctx: h.b });
  });

  it.each(["", "rp_", `rp_${"a".repeat(43)}`, `rpa_${"a".repeat(43)}`, `rp_${"a".repeat(42)}!`, "' or 1=1 --"])("refuses %j", async (key) => {
    await make();
    expect(await callerForAccessKey(key)).toBeNull();
  });

  it("stops a year after it was made", async () => {
    const key = await make();
    expect(await callerForAccessKey(key, new Date(Date.now() + 364 * DAY))).not.toBeNull();
    expect(await callerForAccessKey(key, new Date(Date.now() + 367 * DAY))).toBeNull();
  });

  it("stops as soon as it's removed", async () => {
    const key = await make();
    expect(await removeAccessKey(h.a, (await listAccessKeys(h.a))[0].id)).toBe(true);
    expect(await callerForAccessKey(key)).toBeNull();
  });

  it("ignores scopes it doesn't know", async () => {
    const key = await make();
    await mocks.db.update(accessKeys).set({ scopes: ["read", "everything"] });
    expect((await callerForAccessKey(key))!.scopes).toEqual(["read"]);
  });

  it("notes when it was used, at most every few minutes", async () => {
    const key = await make();
    const used = async () => (await listAccessKeys(h.a))[0].lastUsedAt?.getTime();
    const first = new Date();
    const at = (minutes: number) => new Date(first.getTime() + minutes * 60_000);
    await callerForAccessKey(key, first);
    await callerForAccessKey(key, at(2));
    expect(await used()).toBe(first.getTime());
    await callerForAccessKey(key, at(6));
    expect(await used()).toBe(at(6).getTime());
  });

  it("follows a change of role", async () => {
    const key = await make(h.aMember);
    await setRole(h.a, "sam", "owner");
    expect((await callerForAccessKey(key))!.ctx.role).toBe("owner");
  });
});

describe("keys go with the membership", () => {
  it.each([
    ["leaving", () => leaveHousehold(h.aMember)],
    ["being removed", () => removeMember(h.a, "sam")],
    ["the household being deleted", () => deleteHousehold(h.a, "Household A")],
    ["deleting the account", () => deleteAccount(h.aMember)],
  ])("%s ends them", async (_what, end) => {
    const key = await make(h.aMember);
    expect(await end()).toBe(true);
    expect(await callerForAccessKey(key)).toBeNull();
    expect((await rows()).filter((row) => row.userId === "sam")).toEqual([]);
  });

  it("don't come with them to another household", async () => {
    const key = await make(h.aMember);
    await leaveHousehold(h.aMember);
    expect(await acceptInvite("sam", (await createInvite(h.b)).token)).toEqual({ joined: true });
    expect(await callerForAccessKey(key)).toBeNull();
  });
});

describe("isolation", () => {
  it("nobody lists or removes another person's keys, in or out of the household", async () => {
    const key = await make(h.a);
    const [{ id }] = await listAccessKeys(h.a);
    for (const other of [h.aMember, h.b]) {
      expect(await listAccessKeys(other)).toEqual([]);
      expect(await removeAccessKey(other, id)).toBe(false);
    }
    expect(await removeAccessKey(h.a, "not-an-id")).toBe(false);
    expect(await callerForAccessKey(key)).not.toBeNull();
  });
});
