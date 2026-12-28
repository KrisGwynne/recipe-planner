import "server-only";
import { addRecipePhoto, claimPhotoUpload, photosAvailable, photoUploadGrant, withinRateLimit } from "@/data";
import { originFrom } from "@/lib/request-origin";
import { PHOTO_PROBLEMS } from "@/photos/photo";
import { PictureError, processPicture } from "@/photos/process";
import { errorKind } from "./define-tool";

// Takes a photo from an AI app (PP-375). There's no session here: the secret
// from add_recipe_photo says who it's for and which one recipe, works once,
// and can only add a photo where there's none. It isn't the app's own key, so
// it's safe in a command the app runs.

/** Vercel refuses anything over 4.5 MB before it gets here. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export async function handlePhotoUpload(request: Request): Promise<Response> {
  const secret = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const grant = await photoUploadGrant(secret);
  if (!grant || !photosAvailable()) return answer(401, "This upload has been used or has expired. Call add_recipe_photo again for a new one.");
  // Every try counts, not just the one that works.
  if (!(await withinRateLimit(grant.ctx.userId, "photo"))) return answer(429, PHOTO_PROBLEMS.limit);

  try {
    const file = await bodyWithin(request, MAX_UPLOAD_BYTES);
    if (!file) return answer(413, "That photo is over 4 MB. Make it smaller, e.g. 2000 pixels on its longest side, and send it again.");
    const files = await processPicture(file);
    // Claimed once there's a photo to save, so a bad file can be put right and sent again.
    if (!(await claimPhotoUpload(secret))) return answer(401, "This upload has already been used.");
    if (!(await addRecipePhoto(grant.ctx, grant.recipeId, files))) return answer(409, "Nothing was saved: this recipe already has a photo.");
  } catch (error) {
    if (error instanceof PictureError) return answer(400, error.message);
    console.error("Photo upload failed:", errorKind(error));
    return answer(500, "Something went wrong and the photo wasn't added. In a little while, call add_recipe_photo again for a new upload.");
  }
  return Response.json(
    { status: "added", url: `${originFrom(request.headers)}/recipes/${grant.slug}` },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** The body, or null as soon as it's over the limit, whatever its headers say. */
async function bodyWithin(request: Request, max: number): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length")) > max) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > max) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const answer = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
