import "server-only";
import { and, asc, eq, isNull, lte, min, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { recipePhotos, recipePhotoTidies, recipes } from "@/db/schema";
import { emptyFolder, photosAvailable } from "@/photos/store";

// Makes sure photo files don't outlive their photos (PP-373). They're deleted
// straight away, but the store may be down, or a file may arrive just after
// its recipe was deleted. So whatever could leave a file behind also notes
// its folder here, and a daily job (vercel.json) looks through each one.
// There's no HouseholdContext: the household may be gone, and nothing about
// it is returned.

/** Longer than SENDING_MS, so by now a file is either in use or left over. */
const TIDY_AFTER = "75 minutes";
/** A file this new may be a photo being added now. The browser gets 10 minutes to send one (src/photos/store.ts). */
const SENDING_MS = 60 * 60 * 1000;
/** After the store couldn't be reached. */
const RETRY_MS = 60 * 60 * 1000;
/** The job stops starting on folders after this, and carries on the next day. */
const WORK_MS = 30_000;
const MOST_FOLDERS = 200;

/**
 * SQL that notes a folder if `from` has any rows: for a `with` in the same
 * statement as a delete, so there can't be one without the other. A null
 * recipe is the whole household.
 */
export const noteTidy = (householdId: string, recipeId: string | null, from: SQL): SQL => sql`
  insert into recipe_photo_tidies (household_id, recipe_id, due_at)
  select ${householdId}::uuid, ${recipeId}::uuid, now() + ${TIDY_AFTER}::interval where exists (select 1 from ${from})
`;

/** Notes a recipe's folder, before any new file can be put in it. */
export async function tidyLater(householdId: string, recipeId: string): Promise<void> {
  await getDb().insert(recipePhotoTidies).values({ householdId, recipeId, dueAt: sql`now() + ${TIDY_AFTER}::interval` });
}

/** Deletes the files nothing uses from every folder that's due. One that fails stays noted, for the next time. */
export async function tidyPhotos(now = new Date()): Promise<void> {
  if (!photosAvailable()) return;
  const db = getDb();
  const { householdId, recipeId, dueAt } = recipePhotoTidies;
  const due = await db
    .select({ householdId, recipeId })
    .from(recipePhotoTidies)
    .where(lte(dueAt, now))
    .groupBy(householdId, recipeId)
    .orderBy(asc(min(dueAt)))
    .limit(MOST_FOLDERS);

  const stopAt = Date.now() + WORK_MS;
  for (const folder of due) {
    if (Date.now() > stopAt) return;
    const noted = and(
      eq(householdId, folder.householdId),
      folder.recipeId === null ? isNull(recipeId) : eq(recipeId, folder.recipeId),
      lte(dueAt, now),
    );
    try {
      await tidyFolder(folder, now);
      await db.delete(recipePhotoTidies).where(noted);
    } catch (error) {
      console.error("Couldn't tidy photos:", error instanceof Error ? error.name : "unknown");
      // Later, so folders that keep failing don't hold up the rest.
      await db.update(recipePhotoTidies).set({ dueAt: new Date(now.getTime() + RETRY_MS) }).where(noted);
    }
  }
}

async function tidyFolder(folder: { householdId: string; recipeId: string | null }, now: Date) {
  if (folder.recipeId === null) return emptyFolder(folder);
  const [recipe] = await getDb()
    .select({ version: recipePhotos.version, format: recipePhotos.format })
    .from(recipes)
    .leftJoin(recipePhotos, eq(recipePhotos.recipeId, recipes.id))
    .where(and(eq(recipes.id, folder.recipeId), eq(recipes.householdId, folder.householdId)));
  if (!recipe) return emptyFolder(folder);
  const photo = recipe.version && recipe.format ? { version: recipe.version, format: recipe.format } : null;
  await emptyFolder(folder, { photo, sentAfter: new Date(now.getTime() - SENDING_MS) });
}
