// Recipe photos (PP-373): the rules the browser and the server share. A photo
// is kept in two sizes, both redrawn from what was chosen, which removes what
// the camera stored in it (the location too). They're private files, loaded
// through /api/recipes/<id>/photo.

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

/** The longest side of each size, in pixels: `small` for cards and lists, `full` for the recipe's page. */
export const PHOTO_SIZES = { small: 640, full: 1600 } as const;
export type PhotoSize = keyof typeof PHOTO_SIZES;

/** How photos are kept: WebP, or JPEG from browsers that can't make WebP. */
export type PhotoFormat = "webp" | "jpg";
export const PHOTO_FORMAT_TYPES = { webp: "image/webp", jpg: "image/jpeg" } as const satisfies Record<PhotoFormat, string>;

/** A recipe's photo, as saved. */
export type PhotoRef = { version: string; format: PhotoFormat };

export const PHOTO_PROBLEMS = {
  type: "Choose a JPEG, PNG or WebP photo.",
  size: "Choose a photo of 10 MB or less.",
  limit: "You've added a lot of photos recently. Try again in a little while.",
  failed: "Couldn't add the photo. Check your connection and try again.",
} as const;

/** Why a file can't be a photo, in plain words, or null if it can. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return PHOTO_PROBLEMS.type;
  if (file.size > MAX_PHOTO_BYTES) return PHOTO_PROBLEMS.size;
  return null;
}

/** The size to draw a photo at so its longest side fits, keeping its shape and never enlarging it. */
export function fitWithin(width: number, height: number, longest: number): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Where a recipe's photo loads from. `v` changes with the photo, so browsers can keep it. */
export function photoSrc(recipeId: string, version: string, size: PhotoSize): string {
  return `/api/recipes/${recipeId}/photo?v=${version}&size=${size}`;
}
