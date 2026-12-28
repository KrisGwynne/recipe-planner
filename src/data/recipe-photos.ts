import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { householdMembers, recipePhotos, recipePhotoUploads, recipes } from "@/db/schema";
import type { PhotoFormat, PhotoRef, PhotoSize } from "@/photos/photo";
import { deletePhoto, photoArrived, photosAvailable, photoUpload, readPhoto, storePhoto, type PhotoUpload } from "@/photos/store";
import { contextFor, type HouseholdContext } from "./context";
import { noteTidy, tidyLater } from "./photo-tidy";
import { withinRateLimit } from "./rate-limits";
import { hashSecret, isSecret, newSecret } from "./secrets";

// A recipe's photo (PP-373): one each, shared by the household, and anyone in
// it can add, change or remove it. Recipe ids from the client are only found
// within ctx.householdId. The files are in src/photos/store.ts; whatever
// takes a photo away from a recipe deletes them, and photo-tidy.ts finds any
// that are left.

export { photosAvailable };

const uuid = z.uuid();
const photoRef = z.object({ version: z.uuid(), format: z.enum(["webp", "jpg"]) });

const rows = <T>(result: unknown): T[] => (result as { rows: T[] }).rows;
const ownRecipe = (ctx: HouseholdContext, recipeId: string) => and(eq(recipes.id, recipeId), eq(recipes.householdId, ctx.householdId));
const owner = (ctx: HouseholdContext, recipeId: string) => ({ householdId: ctx.householdId, recipeId });

/** The photo of the household's recipe, or null for none. Undefined when the recipe isn't the household's. */
export async function getRecipePhoto(ctx: HouseholdContext, recipeId: string): Promise<PhotoRef | null | undefined> {
  if (!uuid.safeParse(recipeId).success) return undefined;
  const [row] = await getDb()
    .select({ version: recipePhotos.version, format: recipePhotos.format })
    .from(recipes)
    .leftJoin(recipePhotos, eq(recipePhotos.recipeId, recipes.id))
    .where(ownRecipe(ctx, recipeId));
  if (!row) return undefined;
  return row.version && row.format ? { version: row.version, format: row.format } : null;
}

/** The photo's file, with its version, or null if there isn't one the household may see. */
export async function openRecipePhoto(ctx: HouseholdContext, recipeId: string, size: PhotoSize) {
  const photo = await getRecipePhoto(ctx, recipeId);
  if (!photo || !photosAvailable()) return null;
  const stream = await readPhoto(owner(ctx, recipeId), photo, size);
  return stream && { ...photo, stream };
}

/**
 * Starts adding a photo from the browser: where to send its files, for a few
 * minutes. It isn't the recipe's photo until saveRecipePhoto. "limit" when
 * the person has added too many lately, null if the recipe isn't the
 * household's or there's no store.
 */
export async function startRecipePhoto(ctx: HouseholdContext, recipeId: string, format: PhotoFormat): Promise<PhotoUpload | "limit" | null> {
  const validFormat = photoRef.shape.format.parse(format);
  if (!photosAvailable() || (await getRecipePhoto(ctx, recipeId)) === undefined) return null;
  if (!(await withinRateLimit(ctx.userId, "photo"))) return "limit";
  // For files that are never saved, and for the old photo if it can't be deleted when it's replaced.
  await tidyLater(ctx.householdId, recipeId);
  return photoUpload(owner(ctx, recipeId), validFormat);
}

/** Makes an uploaded photo the recipe's, and deletes the one it replaces. False, changing nothing, if it never arrived. */
export async function saveRecipePhoto(ctx: HouseholdContext, recipeId: string, photo: PhotoRef): Promise<boolean> {
  const valid = photoRef.parse(photo);
  const before = await getRecipePhoto(ctx, recipeId);
  if (before === undefined || !photosAvailable() || !(await photoArrived(owner(ctx, recipeId), valid))) return false;
  const saved = await getDb().execute(sql`
    insert into recipe_photos (recipe_id, version, format, added_by)
    select r.id, ${valid.version}::uuid, ${valid.format}, ${ctx.userId}
    from recipes r where r.id = ${recipeId} and r.household_id = ${ctx.householdId}
    on conflict (recipe_id) do update set
      version = excluded.version, format = excluded.format, added_by = excluded.added_by, added_at = now()
    returning recipe_id
  `);
  if (rows(saved).length === 0) return false;
  if (before && before.version !== valid.version) await deletePhoto(owner(ctx, recipeId), before);
  return true;
}

/** Removes the recipe's photo and deletes its files. False if it had none, or isn't the household's. */
export async function removeRecipePhoto(ctx: HouseholdContext, recipeId: string): Promise<boolean> {
  if (!uuid.safeParse(recipeId).success) return false;
  const [removed] = rows<PhotoRef>(
    await getDb().execute(sql`
      with removed as (
        delete from recipe_photos p using recipes r
        where p.recipe_id = ${recipeId} and r.id = p.recipe_id and r.household_id = ${ctx.householdId}
        returning p.version, p.format
      ),
      tidy as (${noteTidy(ctx.householdId, recipeId, sql`removed`)})
      select version, format from removed
    `),
  );
  if (!removed) return false;
  await deletePhoto(owner(ctx, recipeId), removed);
  return true;
}

// --- From an AI app (PP-375): only ever for a recipe with no photo ---

/** Adds a photo the server drew to a recipe that has none. False, keeping what's there, if it has one or isn't the household's. */
export async function addRecipePhoto(ctx: HouseholdContext, recipeId: string, files: Record<PhotoSize, Buffer>): Promise<boolean> {
  if ((await getRecipePhoto(ctx, recipeId)) !== null) return false;
  await tidyLater(ctx.householdId, recipeId);
  const photo = await storePhoto(owner(ctx, recipeId), files);
  const added = await getDb().execute(sql`
    insert into recipe_photos (recipe_id, version, format, added_by)
    select r.id, ${photo.version}::uuid, ${photo.format}, ${ctx.userId}
    from recipes r where r.id = ${recipeId} and r.household_id = ${ctx.householdId}
    on conflict (recipe_id) do nothing
    returning recipe_id
  `);
  if (rows(added).length > 0) return true;
  // Someone added one at the same moment, or deleted the recipe.
  await deletePhoto(owner(ctx, recipeId), photo);
  return false;
}

export const PHOTO_UPLOAD_MINUTES = 15;

/** A secret that lets an AI app send one photo for this recipe, once, for a few minutes. Null if it isn't the household's. */
export async function createPhotoUpload(ctx: HouseholdContext, recipeId: string, now = new Date()): Promise<string | null> {
  if ((await getRecipePhoto(ctx, recipeId)) === undefined) return null;
  const db = getDb();
  await db.delete(recipePhotoUploads).where(lt(recipePhotoUploads.expiresAt, now));
  const secret = newSecret("rpu_");
  await db.insert(recipePhotoUploads).values({
    secretHash: hashSecret(secret),
    recipeId,
    householdId: ctx.householdId,
    userId: ctx.userId,
    expiresAt: new Date(now.getTime() + PHOTO_UPLOAD_MINUTES * 60 * 1000),
  });
  return secret;
}

export type PhotoUploadGrant = { ctx: HouseholdContext; recipeId: string; slug: string };

const grantFor = (secret: string, now: Date) =>
  and(eq(recipePhotoUploads.secretHash, hashSecret(secret)), gt(recipePhotoUploads.expiresAt, now));

/** Who a secret from createPhotoUpload acts for and the one recipe it's for, or null when it's unknown, used or expired. */
export async function photoUploadGrant(secret: string, now = new Date()): Promise<PhotoUploadGrant | null> {
  if (!isSecret("rpu_", secret)) return null;
  const [found] = await getDb()
    .select({
      recipeId: recipes.id,
      slug: recipes.slug,
      userId: householdMembers.userId,
      householdId: householdMembers.householdId,
      role: householdMembers.role,
    })
    .from(recipePhotoUploads)
    .innerJoin(
      householdMembers,
      and(eq(householdMembers.userId, recipePhotoUploads.userId), eq(householdMembers.householdId, recipePhotoUploads.householdId)),
    )
    .innerJoin(recipes, and(eq(recipes.id, recipePhotoUploads.recipeId), eq(recipes.householdId, recipePhotoUploads.householdId)))
    .where(grantFor(secret, now));
  return found ? { ctx: contextFor(found), recipeId: found.recipeId, slug: found.slug } : null;
}

/** Uses up the secret. True for only one caller, however many try at once. */
export async function claimPhotoUpload(secret: string, now = new Date()): Promise<boolean> {
  const used = await getDb().delete(recipePhotoUploads).where(grantFor(secret, now)).returning({ recipeId: recipePhotoUploads.recipeId });
  return used.length > 0;
}
