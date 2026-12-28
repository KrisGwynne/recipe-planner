import "server-only";
import { del, get, head, list, put } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { PHOTO_FORMAT_TYPES, type PhotoFormat, type PhotoRef, type PhotoSize } from "./photo";

// Photo files in our private Vercel Blob store (PP-373). Only src/data uses
// this: it knows whose recipe it is. Every name is made here from ids in the
// database, never from an address someone sends.
//
// Previews and production share a store, and a preview's database is a copy of
// production's, so each keeps its files in its own folder. A preview can show
// production's photos but never change or delete them.

/** A redrawn photo is far smaller than this. */
const MAX_STORED_BYTES = 5 * 1024 * 1024;
/** How long the browser has to send a photo's files. */
const UPLOAD_MINUTES = 10;
/** The Blob client retries for many minutes; nobody waits that long. */
const TIMEOUT_MS = 20_000;

export type PhotoOwner = { householdId: string; recipeId: string };
export type PhotoUpload = PhotoRef & { files: Record<PhotoSize, { pathname: string; token: string }> };

const token = () => process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined;
const options = () => ({ token: token(), abortSignal: AbortSignal.timeout(TIMEOUT_MS) });

/** Whether there's a store. Without one the app has no photos, and says nothing about them. */
export const photosAvailable = (): boolean => token() !== undefined;

const environment = () => process.env.VERCEL_ENV || "development";
const householdFolder = (householdId: string, env = environment()) => `${env}/recipes/${householdId}/`;
const recipeFolder = ({ householdId, recipeId }: PhotoOwner, env?: string) => `${householdFolder(householdId, env)}${recipeId}/`;
const pathname = (owner: PhotoOwner, { version, format }: PhotoRef, size: PhotoSize, env?: string) =>
  `${recipeFolder(owner, env)}${version}${size === "small" ? "-small" : ""}.${format}`;
const bothSizes = (owner: PhotoOwner, photo: PhotoRef) => [pathname(owner, photo, "full"), pathname(owner, photo, "small")];

/** Lets the browser send one new photo's two files straight to the store, and nothing else. */
export async function photoUpload(owner: PhotoOwner, format: PhotoFormat): Promise<PhotoUpload> {
  const photo: PhotoRef = { version: crypto.randomUUID(), format };
  const file = async (size: PhotoSize) => ({
    pathname: pathname(owner, photo, size),
    token: await generateClientTokenFromReadWriteToken({
      token: token(),
      pathname: pathname(owner, photo, size),
      allowedContentTypes: [PHOTO_FORMAT_TYPES[format]],
      maximumSizeInBytes: MAX_STORED_BYTES,
      validUntil: Date.now() + UPLOAD_MINUTES * 60 * 1000,
      addRandomSuffix: false,
      allowOverwrite: false,
    }),
  });
  return { ...photo, files: { full: await file("full"), small: await file("small") } };
}

/** Whether the photo's full-size file has arrived, as the type it should be. */
export async function photoArrived(owner: PhotoOwner, photo: PhotoRef): Promise<boolean> {
  try {
    const file = await head(pathname(owner, photo, "full"), options());
    return file.contentType === PHOTO_FORMAT_TYPES[photo.format] && file.size > 0 && file.size <= MAX_STORED_BYTES;
  } catch {
    return false;
  }
}

/** Saves a photo the server drew (one from an AI app). */
export async function storePhoto(owner: PhotoOwner, files: Record<PhotoSize, Buffer>): Promise<PhotoRef> {
  const photo: PhotoRef = { version: crypto.randomUUID(), format: "webp" };
  const store = (size: PhotoSize) =>
    put(pathname(owner, photo, size), files[size], {
      ...options(),
      access: "private",
      contentType: PHOTO_FORMAT_TYPES.webp,
      addRandomSuffix: false,
    });
  await Promise.all([store("full"), store("small")]);
  return photo;
}

/** The photo at a size, or null if it's missing or isn't the kind of file it should be. The small one falls back to the full. */
export async function readPhoto(owner: PhotoOwner, photo: PhotoRef, size: PhotoSize): Promise<ReadableStream<Uint8Array> | null> {
  const environments = environment() === "production" ? ["production"] : [environment(), "production"];
  const sizes: PhotoSize[] = size === "small" ? ["small", "full"] : ["full"];
  for (const env of environments) {
    for (const each of sizes) {
      const file = await get(pathname(owner, photo, each, env), { access: "private", token: token() }).catch(() => null);
      if (file?.statusCode === 200 && file.blob.contentType === PHOTO_FORMAT_TYPES[photo.format]) return file.stream;
    }
  }
  return null;
}

// Deleting straight away never fails what the person did: the photo is already
// gone from the database, so nobody can load the file. Anything left is found
// by the daily tidy (src/data/photo-tidy.ts), which uses emptyFolder.

/** Deletes a photo's files. */
export const deletePhoto = (owner: PhotoOwner, photo: PhotoRef): Promise<void> =>
  quietly("delete a photo", () => del(bothSizes(owner, photo), options()));

/** Deletes every photo file of a deleted recipe. */
export const deleteRecipePhotos = (owner: PhotoOwner): Promise<void> => quietly("delete a recipe's photos", () => emptyFolder(owner));

/** Deletes every photo file of a deleted household. */
export const deleteHouseholdPhotos = (householdId: string): Promise<void> =>
  quietly("delete a household's photos", () => emptyFolder({ householdId, recipeId: null }));

/**
 * Deletes the files of a recipe, or of a whole household when `recipeId` is
 * null. `except` spares a recipe's photo and anything sent since a time.
 * Unlike the others, throws if the store can't be reached.
 */
export async function emptyFolder(
  { householdId, recipeId }: { householdId: string; recipeId: string | null },
  except?: { photo: PhotoRef | null; sentAfter: Date },
): Promise<void> {
  if (recipeId === null) return deleteFolder(householdFolder(householdId));
  const owner = { householdId, recipeId };
  const kept = except?.photo ? bothSizes(owner, except.photo) : [];
  await deleteFolder(recipeFolder(owner), (file) => !kept.includes(file.pathname) && !(except && file.uploadedAt > except.sentAfter));
}

async function deleteFolder(prefix: string, which: (file: { pathname: string; uploadedAt: Date }) => boolean = () => true) {
  // Listed in full first: deleting while paging could skip files.
  const files: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, ...options() });
    files.push(...page.blobs.filter(which).map((file) => file.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  for (let i = 0; i < files.length; i += 100) await del(files.slice(i, i + 100), options());
}

async function quietly(what: string, work: () => Promise<void>) {
  if (!photosAvailable()) return;
  try {
    await work();
  } catch (error) {
    console.error(`Couldn't ${what}:`, error instanceof Error ? error.name : "unknown");
  }
}
