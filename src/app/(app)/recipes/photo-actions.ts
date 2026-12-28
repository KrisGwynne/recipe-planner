"use server";

import { revalidatePath } from "next/cache";
import { removeRecipePhoto, requireHousehold, saveRecipePhoto, startRecipePhoto } from "@/data";
import type { PhotoFormat, PhotoRef } from "@/photos/photo";

// Adding, changing and removing a recipe's photo (PP-373). The browser sends
// the files straight to the store between the first two. Recipe ids come from
// the browser, so they're only looked up within the signed-in household.

/** Where to send a new photo's files, "limit" when they've added too many lately, or null. */
export async function startPhotoAction(recipeId: string, format: PhotoFormat) {
  const { ctx } = await requireHousehold();
  try {
    return await startRecipePhoto(ctx, recipeId, format);
  } catch {
    return null;
  }
}

/** Once the files are there: makes it the recipe's photo, in place of any other. */
export async function savePhotoAction(recipeId: string, photo: PhotoRef): Promise<boolean> {
  const { ctx } = await requireHousehold();
  return changed(() => saveRecipePhoto(ctx, recipeId, photo));
}

export async function removePhotoAction(recipeId: string): Promise<boolean> {
  const { ctx } = await requireHousehold();
  return changed(() => removeRecipePhoto(ctx, recipeId));
}

async function changed(change: () => Promise<boolean>): Promise<boolean> {
  try {
    if (!(await change())) return false;
  } catch {
    return false;
  }
  revalidatePath("/recipes", "layout");
  return true;
}
