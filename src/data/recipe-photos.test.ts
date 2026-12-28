import { readFileSync } from "node:fs";
import { getPayloadFromClientToken } from "@vercel/blob/client";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { householdMembers, recipePhotos, recipePhotoUploads } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { PhotoUpload } from "@/photos/store";
import { blobs, resetBlobs, store, upload } from "@/photos/test-blob";
import type { Recipe } from "@/types/recipe";
import { deleteAccount, deleteHousehold, removeMember } from "./households";
import {
  addRecipePhoto,
  claimPhotoUpload,
  createPhotoUpload,
  getRecipePhoto,
  openRecipePhoto,
  photoUploadGrant,
  removeRecipePhoto,
  saveRecipePhoto,
  startRecipePhoto,
} from "./recipe-photos";
import { RATE_LIMITS } from "./rate-limits";
import { deleteRecipe, listRecipes, saveRecipe } from "./recipes";
import { twoHouseholds, type TwoHouseholds } from "./test-fixtures";

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@vercel/blob", async () => (await import("@/photos/test-blob")).blobModule);

const example = (slug: string): Recipe => JSON.parse(readFileSync(new URL(`../../examples/${slug}.json`, import.meta.url), "utf8"));
const pasta = example("lemony-tuna-tomato-caper-pasta");
const noodles = example("char-siu-tofoo-noodles");
const HOUR = 60 * 60 * 1000;
const files = { full: Buffer.from("full"), small: Buffer.from("small") };

let h: TwoHouseholds;
let mine: string;
let theirs: string;

beforeEach(async () => {
  resetBlobs();
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  mine = (await saveRecipe(h.a, pasta)).id;
  theirs = (await saveRecipe(h.b, pasta)).id;
});

const start = async (ctx = h.a, recipe = mine) => (await startRecipePhoto(ctx, recipe, "webp")) as PhotoUpload;
const send = ({ files }: PhotoUpload) => [files.full, files.small].forEach(({ pathname }) => upload(pathname));
const ref = ({ version, format }: PhotoUpload) => ({ version, format });

/** Adds a photo the way the browser does. */
async function add(ctx = h.a, recipe = mine) {
  const started = await start(ctx, recipe);
  send(started);
  expect(await saveRecipePhoto(ctx, recipe, ref(started))).toBe(true);
  return started;
}

describe("adding a photo", () => {
  it("lets the browser send two named files, as private pictures, for a few minutes", async () => {
    const started = await start();
    const folder = `production/recipes/${h.a.householdId}/${mine}/${started.version}`;
    expect(started.files.full.pathname).toBe(`${folder}.webp`);
    expect(started.files.small.pathname).toBe(`${folder}-small.webp`);
    const allowed = getPayloadFromClientToken(started.files.full.token);
    expect(allowed).toMatchObject({
      pathname: `${folder}.webp`,
      allowedContentTypes: ["image/webp"],
      maximumSizeInBytes: 5 * 1024 * 1024,
      allowOverwrite: false,
      addRandomSuffix: false,
    });
    expect(allowed.validUntil).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
    expect(started.files.full.token).not.toContain("secret");
  });

  it("isn't the recipe's photo until it's saved, then the whole household has it", async () => {
    const started = await start();
    send(started);
    expect(await getRecipePhoto(h.a, mine)).toBeNull();
    expect(await saveRecipePhoto(h.a, mine, ref(started))).toBe(true);
    expect(await getRecipePhoto(h.aMember, mine)).toEqual(ref(started));
    expect((await listRecipes(h.aMember))[0].photo).toBe(started.version);
  });

  it("isn't saved if the file never arrived, or isn't the picture it should be", async () => {
    const started = await start();
    expect(await saveRecipePhoto(h.a, mine, ref(started))).toBe(false);
    upload(started.files.full.pathname, { contentType: "text/html" });
    expect(await saveRecipePhoto(h.a, mine, ref(started))).toBe(false);
    expect(await getRecipePhoto(h.a, mine)).toBeNull();
  });

  it("refuses a made-up format or version", async () => {
    await expect(startRecipePhoto(h.a, mine, "svg" as "webp")).rejects.toThrow();
    await expect(saveRecipePhoto(h.a, mine, { version: "../../x", format: "webp" })).rejects.toThrow();
  });

  it("stops at the hourly limit", async () => {
    for (let i = 0; i < RATE_LIMITS.photo.max; i++) await start();
    expect(await startRecipePhoto(h.a, mine, "webp")).toBe("limit");
    expect(await startRecipePhoto(h.aMember, mine, "webp")).toHaveProperty("version");
  });

  it("does nothing without a store", async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(await startRecipePhoto(h.a, mine, "webp")).toBeNull();
    expect(await deleteRecipe(h.a, mine)).toBe(true);
  });

  it("keeps the photo when the recipe is imported again", async () => {
    const { version } = await add();
    await saveRecipe(h.a, { ...pasta, name: "New name" });
    expect((await getRecipePhoto(h.a, mine))?.version).toBe(version);
  });
});

describe("deleting files", () => {
  it("deletes the old photo when it's changed, and both sizes when it's removed", async () => {
    const first = await add();
    const second = await add(h.aMember);
    expect([...blobs.keys()]).toEqual([second.files.full.pathname, second.files.small.pathname]);
    expect(blobs.has(first.files.full.pathname)).toBe(false);
    expect(await removeRecipePhoto(h.a, mine)).toBe(true);
    expect(blobs.size).toBe(0);
    expect(await getRecipePhoto(h.a, mine)).toBeNull();
    expect(await removeRecipePhoto(h.a, mine)).toBe(false);
  });

  it("saving the same photo twice keeps it", async () => {
    const photo = await add();
    expect(await saveRecipePhoto(h.a, mine, ref(photo))).toBe(true);
    expect(blobs.size).toBe(2);
  });

  it("tidies uploads that were never finished, but not one that may be going on now", async () => {
    const [old, recent] = [await start(), await start()];
    upload(old.files.full.pathname, { age: 2 * HOUR });
    upload(recent.files.full.pathname);
    const saved = await add();
    expect([...blobs.keys()].sort()).toEqual([recent.files.full.pathname, saved.files.full.pathname, saved.files.small.pathname].sort());
  });

  it("deletes a deleted recipe's files, and no other recipe's", async () => {
    const other = await add(h.a, (await saveRecipe(h.a, noodles)).id);
    await add();
    upload((await start()).files.full.pathname);
    expect(await deleteRecipe(h.a, mine)).toBe(true);
    expect([...blobs.keys()]).toEqual([other.files.full.pathname, other.files.small.pathname]);
  });

  it("deletes a deleted household's files, every page of them, and no other household's", async () => {
    await add();
    await add(h.a, (await saveRecipe(h.a, noodles)).id);
    const kept = await add(h.b, theirs);
    expect(await deleteHousehold(h.a, "wrong name")).toBe(false);
    expect(blobs.size).toBe(6);
    expect(await deleteHousehold(h.a, "Household A")).toBe(true);
    expect([...blobs.keys()]).toEqual([kept.files.full.pathname, kept.files.small.pathname]);
  });

  it("deletes them with an account only when the household goes too", async () => {
    await add(h.aMember);
    await add(h.b, theirs);
    expect(await deleteAccount(h.aMember)).toBe(true);
    expect(blobs.size).toBe(4);
    expect(await getRecipePhoto(h.a, mine)).not.toBeNull();
    expect(await deleteAccount(h.b, "Household B")).toBe(true);
    expect(blobs.size).toBe(2);
  });

  it("still deletes the recipe when the store is down", async () => {
    await add();
    store.down = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteRecipe(h.a, mine)).toBe(true);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe("previews, which share production's store and start from a copy of its database", () => {
  it("show production's photos, and never delete or change them", async () => {
    const production = await add();
    process.env.VERCEL_ENV = "preview";
    expect(await openRecipePhoto(h.a, mine, "small")).toMatchObject({ version: production.version });

    const changed = await add();
    expect(changed.files.full.pathname).toMatch(/^preview\//);
    await deleteRecipe(h.a, mine);
    await deleteHousehold(h.a, "Household A");
    expect([...blobs.keys()]).toEqual([production.files.full.pathname, production.files.small.pathname]);
  });

  it("aren't seen by production", async () => {
    process.env.VERCEL_ENV = "preview";
    await add();
    process.env.VERCEL_ENV = "production";
    expect(await openRecipePhoto(h.a, mine, "full")).toBeNull();
  });
});

describe("opening a photo", () => {
  it("gives the full photo when the small one is missing", async () => {
    const photo = await add();
    blobs.delete(photo.files.small.pathname);
    expect(await openRecipePhoto(h.a, mine, "small")).not.toBeNull();
  });

  it("gives nothing for a file that isn't the picture it should be", async () => {
    const photo = await add();
    upload(photo.files.full.pathname, { contentType: "text/html" });
    expect(await openRecipePhoto(h.a, mine, "full")).toBeNull();
  });
});

describe("another household's recipe", () => {
  it("can't be read, changed or removed", async () => {
    const photo = await add(h.b, theirs);
    expect(await getRecipePhoto(h.a, theirs)).toBeUndefined();
    expect(await openRecipePhoto(h.a, theirs, "full")).toBeNull();
    expect(await startRecipePhoto(h.a, theirs, "webp")).toBeNull();
    expect(await saveRecipePhoto(h.a, theirs, ref(photo))).toBe(false);
    expect(await removeRecipePhoto(h.a, theirs)).toBe(false);
    expect(await addRecipePhoto(h.a, theirs, files)).toBe(false);
    expect(await createPhotoUpload(h.a, theirs)).toBeNull();
    expect(await deleteRecipe(h.a, theirs)).toBe(false);
    expect(await getRecipePhoto(h.b, theirs)).toEqual(ref(photo));
    expect(blobs.size).toBe(2);
  });

  it("can't lend its photo to one of ours", async () => {
    const photo = await add(h.b, theirs);
    expect(await saveRecipePhoto(h.a, mine, ref(photo))).toBe(false);
    expect(await getRecipePhoto(h.a, mine)).toBeNull();
  });

  it("isn't found by ids that aren't ids", async () => {
    expect(await getRecipePhoto(h.a, "not-a-uuid")).toBeUndefined();
    expect(await removeRecipePhoto(h.a, "not-a-uuid")).toBe(false);
  });
});

describe("from an AI app", () => {
  it("adds one where there's none, and never replaces one", async () => {
    expect(await addRecipePhoto(h.a, mine, files)).toBe(true);
    const first = await getRecipePhoto(h.a, mine);
    expect(first).toMatchObject({ format: "webp" });
    expect(await addRecipePhoto(h.a, mine, files)).toBe(false);
    expect(await getRecipePhoto(h.a, mine)).toEqual(first);
    expect(blobs.size).toBe(2);
  });

  it("keeps the other photo when two are added at once, and leaves no files behind", async () => {
    const added = await Promise.all([addRecipePhoto(h.a, mine, files), addRecipePhoto(h.aMember, mine, files)]);
    expect(added.filter(Boolean)).toHaveLength(1);
    expect(blobs.size).toBe(2);
    const photo = await openRecipePhoto(h.a, mine, "full");
    expect(photo).not.toBeNull();
  });

  it("gives a secret for one photo, one recipe, once, and stores only its hash", async () => {
    const secret = (await createPhotoUpload(h.aMember, mine))!;
    expect(secret).toMatch(/^rpu_/);
    expect(JSON.stringify(await mocks.db.select().from(recipePhotoUploads))).not.toContain(secret);
    expect(await photoUploadGrant(secret)).toEqual({ ctx: h.aMember, recipeId: mine, slug: pasta.id });
    const claims = await Promise.all([claimPhotoUpload(secret), claimPhotoUpload(secret)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await photoUploadGrant(secret)).toBeNull();
  });

  it("the secret stops working after 15 minutes, and old ones are cleared", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const secret = (await createPhotoUpload(h.a, mine, now))!;
    const later = (minutes: number) => new Date(now.getTime() + minutes * 60 * 1000);
    expect(await photoUploadGrant(secret, later(14))).not.toBeNull();
    expect(await photoUploadGrant(secret, later(15))).toBeNull();
    expect(await claimPhotoUpload(secret, later(15))).toBe(false);
    await createPhotoUpload(h.a, mine, later(20));
    expect(await mocks.db.select().from(recipePhotoUploads)).toHaveLength(1);
  });

  it("the secret stops working when the person leaves the household or the recipe goes", async () => {
    const sams = (await createPhotoUpload(h.aMember, mine))!;
    await removeMember(h.a, "sam");
    expect(await photoUploadGrant(sams)).toBeNull();
    const kriss = (await createPhotoUpload(h.a, mine))!;
    await deleteRecipe(h.a, mine);
    expect(await photoUploadGrant(kriss)).toBeNull();
    expect(await mocks.db.select().from(householdMembers).where(eq(householdMembers.userId, "kris"))).toHaveLength(1);
  });

  it("nothing else is a secret", async () => {
    for (const wrong of ["", "rpu_", "rpu_short", `rp_${"a".repeat(43)}`, `rpu_${"a".repeat(43)}`]) expect(await photoUploadGrant(wrong)).toBeNull();
  });
});

it("a photo stays, without a name, when the person who added it deletes their account", async () => {
  await add(h.aMember);
  await deleteAccount(h.aMember);
  expect(await mocks.db.select({ addedBy: recipePhotos.addedBy }).from(recipePhotos)).toEqual([{ addedBy: null }]);
});
