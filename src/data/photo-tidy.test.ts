import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/tidy-photos/route";
import type { Db } from "@/db";
import { recipePhotoTidies } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { PhotoUpload } from "@/photos/store";
import { blobs, resetBlobs, store, upload } from "@/photos/test-blob";
import type { Recipe } from "@/types/recipe";
import { deleteAccount, deleteHousehold } from "./households";
import { tidyPhotos } from "./photo-tidy";
import { addRecipePhoto, removeRecipePhoto, saveRecipePhoto, startRecipePhoto } from "./recipe-photos";
import { deleteRecipe, saveRecipe } from "./recipes";
import { twoHouseholds, type TwoHouseholds } from "./test-fixtures";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@vercel/blob", async () => (await import("@/photos/test-blob")).blobModule);

const example = (slug: string): Recipe => JSON.parse(readFileSync(new URL(`../../examples/${slug}.json`, import.meta.url), "utf8"));
const pasta = example("lemony-tuna-tomato-caper-pasta");

let h: TwoHouseholds;
let mine: string;
let theirs: PhotoUpload;
const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(async () => {
  resetBlobs();
  error.mockClear();
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  mine = (await saveRecipe(h.a, pasta)).id;
  // Another household's photo, which nothing here may touch.
  theirs = await add(h.b, (await saveRecipe(h.b, pasta)).id);
});

const names = ({ files }: PhotoUpload) => [files.full.pathname, files.small.pathname];
const start = async (ctx = h.a, recipe = mine) => (await startRecipePhoto(ctx, recipe, "webp")) as PhotoUpload;
const save = ({ version, format }: PhotoUpload, ctx = h.a, recipe = mine) => saveRecipePhoto(ctx, recipe, { version, format });

async function add(ctx = h.a, recipe = mine) {
  const started = await start(ctx, recipe);
  names(started).forEach((name) => upload(name));
  expect(await save(started, ctx, recipe)).toBe(true);
  return started;
}

const later = (minutes: number) => new Date(Date.now() + minutes * 60 * 1000);
/** Files keep their real times, so the job is run as if it were the next day. */
const nextDay = () => tidyPhotos(later(24 * 60));
const noted = () => mocks.db.select().from(recipePhotoTidies);
const left = () => [...blobs.keys()].sort();

/** Adds a photo, and has the job run since, so only what happens next can note its folder. */
async function addEarlier() {
  const photo = await add();
  await nextDay();
  expect(await noted()).toEqual([]);
  return photo;
}

async function whileDown(work: () => Promise<unknown>) {
  store.down = true;
  expect(await work()).toBe(true);
  store.down = false;
}

describe("when the store was down", () => {
  it("deletes a deleted recipe's files later", async () => {
    await addEarlier();
    await whileDown(() => deleteRecipe(h.a, mine));
    expect(blobs.size).toBe(4);
    await nextDay();
    expect(left()).toEqual(names(theirs).sort());
    expect(await noted()).toEqual([]);
  });

  it("deletes a deleted household's files later, and an account's that took its household", async () => {
    await addEarlier();
    await whileDown(() => deleteHousehold(h.a, "Household A"));
    await nextDay();
    expect(left()).toEqual(names(theirs).sort());
    await whileDown(() => deleteAccount(h.b, "Household B"));
    await nextDay();
    expect(left()).toEqual([]);
  });

  it("deletes a removed photo later, and one that was replaced", async () => {
    const first = await addEarlier();
    const second = await start();
    names(second).forEach((name) => upload(name));
    // Only deleting fails: the new photo has to be found for it to be saved.
    const del = vi.spyOn((await import("@/photos/test-blob")).blobModule, "del").mockRejectedValue(new Error("down"));
    expect(await save(second)).toBe(true);
    del.mockRestore();
    expect(left()).toEqual([...names(first), ...names(second), ...names(theirs)].sort());
    await nextDay();
    expect(left()).toEqual([...names(second), ...names(theirs)].sort());

    await whileDown(() => removeRecipePhoto(h.a, mine));
    await nextDay();
    expect(left()).toEqual(names(theirs).sort());
  });

  it("keeps trying, an hour or more apart, until it's back", async () => {
    await addEarlier();
    await whileDown(() => deleteRecipe(h.a, mine));
    store.down = true;
    error.mockClear();
    await nextDay();
    // Trying again at once does nothing.
    expect(error).toHaveBeenCalledTimes(1);
    await nextDay();
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain(mine);
    store.down = false;
    await tidyPhotos(later(25 * 60 + 1));
    expect(left()).toEqual(names(theirs).sort());
    expect(await noted()).toEqual([]);
  });
});

describe("files that arrive too late", () => {
  it("are deleted when the recipe went while they were being sent", async () => {
    const sending = await start();
    expect(await deleteRecipe(h.a, mine)).toBe(true);
    names(sending).forEach((name) => upload(name));
    expect(await save(sending)).toBe(false);
    expect(blobs.size).toBe(4);
    await nextDay();
    expect(left()).toEqual(names(theirs).sort());
  });

  it("are deleted when the household went while they were being sent", async () => {
    const sending = await start();
    expect(await deleteHousehold(h.a, "Household A")).toBe(true);
    names(sending).forEach((name) => upload(name));
    await nextDay();
    expect(left()).toEqual(names(theirs).sort());
  });

  it("aren't missed by looking while they can still arrive", async () => {
    await start();
    await deleteRecipe(h.a, mine);
    await tidyPhotos(later(70));
    expect(await noted()).toHaveLength(3);
  });
});

describe("the recipe's own photo", () => {
  it("is kept, and only uploads nobody finished go", async () => {
    const abandoned = await start();
    names(abandoned).forEach((name) => upload(name));
    const kept = await add();
    await nextDay();
    expect(left()).toEqual([...names(kept), ...names(theirs)].sort());
  });

  it("is kept when an AI app added it", async () => {
    expect(await addRecipePhoto(h.a, mine, { full: Buffer.from("full"), small: Buffer.from("small") })).toBe(true);
    const before = left();
    await nextDay();
    expect(left()).toEqual(before);
    expect(await noted()).toEqual([]);
  });

  it("isn't mistaken for a leftover while it's being added", async () => {
    await start();
    const now = later(76);
    const sending = await start();
    names(sending).forEach((name) => upload(name, { age: -70 * 60 * 1000 }));
    await tidyPhotos(now);
    expect(left()).toEqual([...names(sending), ...names(theirs)].sort());
  });
});

it("leaves a note only when something was really deleted", async () => {
  await mocks.db.delete(recipePhotoTidies);
  expect(await deleteRecipe(h.b, mine)).toBe(false);
  expect(await removeRecipePhoto(h.a, mine)).toBe(false);
  expect(await deleteHousehold(h.a, "wrong name")).toBe(false);
  expect(await deleteAccount(h.a, "wrong name")).toBe(false);
  expect(await noted()).toEqual([]);
});

it("a preview never deletes production's files", async () => {
  await add();
  const production = left();
  process.env.VERCEL_ENV = "preview";
  await deleteRecipe(h.a, mine);
  await deleteHousehold(h.b, "Household B");
  await nextDay();
  expect(left()).toEqual(production);
});

it("waits for there to be a store", async () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  await deleteRecipe(h.a, mine);
  const before = await noted();
  await nextDay();
  expect(await noted()).toEqual(before);
});

it("the daily job does what's due, and says nothing", async () => {
  await add();
  await whileDown(() => deleteRecipe(h.a, mine));
  await mocks.db.update(recipePhotoTidies).set({ dueAt: later(-1) });
  const response = await GET();
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
  expect(left()).toEqual(names(theirs).sort());
  const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  expect(crons).toEqual([{ path: "/api/tidy-photos", schedule: "17 3 * * *" }]);
});
