import { PHOTO_FORMAT_TYPES, PHOTO_SIZES, fitWithin, type PhotoFormat, type PhotoSize } from "./photo";

// Redraws a chosen photo in the browser before it's sent (PP-373): it's the
// right way up, small enough to send, and nothing the camera stored in it
// survives, its location included. Browser only.

/**
 * The photo in both sizes, as WebP or, where the browser can't make that,
 * JPEG. Null when the browser can't read or redraw it: the original is never
 * sent instead, because it may say where it was taken.
 */
export async function redrawPhoto(file: Blob): Promise<{ format: PhotoFormat; files: Record<PhotoSize, Blob> } | null> {
  let bitmap: ImageBitmap;
  try {
    // Turns it the way up the camera says.
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    for (const format of ["webp", "jpg"] as const) {
      const full = await draw(bitmap, "full", format);
      const small = full && (await draw(bitmap, "small", format));
      if (full && small) return { format, files: { full, small } };
    }
    return null;
  } finally {
    bitmap.close();
  }
}

async function draw(bitmap: ImageBitmap, size: PhotoSize, format: PhotoFormat): Promise<Blob | null> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_SIZES[size]);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  // Behind any see-through parts, which JPEG would turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const type = PHOTO_FORMAT_TYPES[format];
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.82));
  // A browser that can't make this type gives back a PNG.
  return blob?.type === type ? blob : null;
}
