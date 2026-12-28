import { readFileSync } from "node:fs";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recipe-photo/route";
import { isPublicPath } from "@/auth/routes";
import { createAccessKey, getRecipePhoto, saveRecipe } from "@/data";
import { RATE_LIMITS, withinRateLimit } from "@/data/rate-limits";
import { twoHouseholds, type TwoHouseholds } from "@/data/test-fixtures";
import type { Db } from "@/db";
import { createTestDb } from "@/db/test-db";
import { blobs, resetBlobs, store } from "@/photos/test-blob";
import type { Recipe } from "@/types/recipe";
import { callTool, listTools } from "../test-client";

// Adding a photo from an AI app (PP-375), through the real routes.

const mocks = vi.hoisted(() => ({ db: undefined as unknown as Db, fetchPicture: vi.fn() }));
vi.mock("@/db", () => ({ getDb: () => mocks.db }));
vi.mock("@/auth", () => ({ requireUser: () => { throw new Error("read the session"); } }));
vi.mock("@vercel/blob", async () => (await import("@/photos/test-blob")).blobModule);
vi.mock("@/photos/fetch-picture", () => ({ fetchPicture: mocks.fetchPicture }));

const read = (slug: string): Recipe => JSON.parse(readFileSync(new URL(`../../../examples/${slug}.json`, import.meta.url), "utf8"));
const pasta = read("lemony-tuna-tomato-caper-pasta");
const noodles = read("char-siu-tofoo-noodles");
const link = `https://recipes.example/recipes/${pasta.id}`;
const picture_url = "https://example.com/pasta.jpg";
const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: "tomato" } }).jpeg().toBuffer();

let h: TwoHouseholds;
let key: string;
let mine: string;

beforeEach(async () => {
  resetBlobs();
  mocks.fetchPicture.mockReset().mockResolvedValue(photo);
  mocks.db = await createTestDb();
  h = await twoHouseholds(mocks.db);
  key = (await createAccessKey(h.a, { name: "Claude", scopes: ["read", "recipes:write"] }))!;
  mine = (await saveRecipe(h.a, pasta)).id;
});

const add = (input: object = {}, secret = key) => callTool(secret, "add_recipe_photo", { id: pasta.id, ...input });
const saved = () => getRecipePhoto(h.a, mine);

type Upload = { url: string; authorization: string };
const ask = async () => (await add()).structuredContent!.upload as Upload;
const send = (authorization: string, body: BodyInit = new Uint8Array(photo), headers: Record<string, string> = {}) =>
  POST(new Request("https://recipes.example/api/recipe-photo", { method: "POST", headers: { host: "recipes.example", authorization, ...headers }, body }));

describe("add_recipe_photo", () => {
  it("is only offered to a connection that may add recipes, and says it goes on the web but replaces nothing", async () => {
    const tool = (await listTools(key)).find(({ name }) => name === "add_recipe_photo")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
    const reader = (await createAccessKey(h.a, { name: "Reader", scopes: ["read"] }))!;
    expect((await listTools(reader)).map(({ name }) => name)).not.toContain("add_recipe_photo");
    await add({ picture_url }, reader);
    expect(await saved()).toBeNull();
  });

  it("adds the picture at a web address, redrawn", async () => {
    const { structuredContent } = await add({ picture_url });
    expect(structuredContent).toEqual({ status: "added", url: link, add_link: null, upload: null });
    expect(mocks.fetchPicture).toHaveBeenCalledWith(picture_url);
    expect(await saved()).toMatchObject({ format: "webp" });
    expect(await getRecipePhoto(h.aMember, mine)).not.toBeNull();
    expect(blobs.size).toBe(2);
  });

  it("never replaces a photo, or even fetches one", async () => {
    await add({ picture_url });
    const before = await saved();
    mocks.fetchPicture.mockClear();
    for (const input of [{ picture_url }, {}]) {
      expect((await add(input)).structuredContent).toEqual({ status: "already_has_photo", url: link, add_link: null, upload: null });
    }
    expect(mocks.fetchPicture).not.toHaveBeenCalled();
    expect(await saved()).toEqual(before);
  });

  it("says when it isn't a photo, with a link for the user to add one", async () => {
    mocks.fetchPicture.mockResolvedValue(Buffer.from("<html>"));
    const { isError, content } = await add({ picture_url });
    expect(isError).toBe(true);
    expect(content[0].text).toContain("isn't a JPEG, PNG or WebP photo");
    expect(content[0].text).toContain(`${link}?photo=add`);
    expect(await saved()).toBeNull();
  });

  it("can't reach another household's recipe", async () => {
    const theirs = (await saveRecipe(h.b, noodles)).id;
    for (const input of [{ picture_url }, {}]) {
      const other = await add({ id: noodles.id, ...input });
      const none = await add({ id: "no-such-recipe", ...input });
      expect(other.isError).toBe(true);
      expect(other.content[0].text.replace(noodles.id, "?")).toBe(none.content[0].text.replace("no-such-recipe", "?"));
    }
    expect(mocks.fetchPicture).not.toHaveBeenCalled();
    expect(await getRecipePhoto(h.b, theirs)).toBeNull();
  });

  it("stops at the hourly limit, before fetching anything", async () => {
    await withinRateLimit("kris", "photo", RATE_LIMITS.photo.max);
    expect((await add({ picture_url })).content[0].text).toContain("a lot of photos recently");
    expect(mocks.fetchPicture).not.toHaveBeenCalled();
  });

  it("says so when there's nowhere to keep photos", async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect((await add({ picture_url })).content[0].text).toBe("Recipe planner can't keep photos at the moment.");
  });
});

describe("sending the photo's file", () => {
  it("offers an address and a link, saving nothing yet", async () => {
    const { structuredContent } = await add();
    expect(structuredContent).toMatchObject({
      status: "send_file",
      url: link,
      add_link: `${link}?photo=add`,
      upload: { url: "https://recipes.example/api/recipe-photo", method: "POST", expires_in_minutes: 15 },
    });
    expect((structuredContent!.upload as Upload).authorization).toMatch(/^Bearer rpu_/);
    expect(await saved()).toBeNull();
    expect(isPublicPath("/api/recipe-photo")).toBe(true);
    expect(isPublicPath("/api/recipes/x/photo")).toBe(false);
  });

  it("adds the photo, once", async () => {
    const { authorization } = await ask();
    const response = await send(authorization);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "added", url: link });
    expect(await saved()).toMatchObject({ format: "webp" });
    expect((await send(authorization)).status).toBe(401);
    expect(blobs.size).toBe(2);
  });

  it("lets a bad file be put right with the same address", async () => {
    const { authorization } = await ask();
    expect((await send(authorization, "not a photo")).status).toBe(400);
    expect((await send(authorization, new Uint8Array(5 * 1024 * 1024))).status).toBe(413);
    expect((await send(authorization, new Uint8Array(1), { "content-length": "99999999" })).status).toBe(413);
    expect((await send(authorization)).status).toBe(200);
  });

  it("doesn't replace a photo added in the meantime", async () => {
    const { authorization } = await ask();
    await add({ picture_url });
    const before = await saved();
    expect((await send(authorization)).status).toBe(409);
    expect(await saved()).toEqual(before);
    expect(blobs.size).toBe(2);
  });

  it("refuses anything but the secret it gave, the person's own key included", async () => {
    for (const wrong of ["", "Bearer ", `Bearer ${key}`, `Bearer rpu_${"a".repeat(43)}`]) expect((await send(wrong)).status).toBe(401);
    expect(await saved()).toBeNull();
  });

  it("counts every try against the hourly limit", async () => {
    const { authorization } = await ask();
    await withinRateLimit("kris", "photo", RATE_LIMITS.photo.max - 1);
    expect((await send(authorization, "not a photo")).status).toBe(400);
    expect((await send(authorization)).status).toBe(429);
  });

  it("hides what went wrong when the store is down", async () => {
    const { authorization } = await ask();
    store.down = true;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await send(authorization);
    expect(response.status).toBe(500);
    const { error: message } = await response.json();
    expect(message).not.toContain("store is down");
    // The secret is used up, so it says how to get another.
    expect(message).toContain("call add_recipe_photo again");
    expect((await send(authorization)).status).toBe(401);
    expect(JSON.stringify(error.mock.calls)).not.toContain("store is down");
    error.mockRestore();
    expect(await saved()).toBeNull();
  });
});
