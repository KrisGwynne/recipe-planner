import "server-only";
import sharp from "sharp";
import { PHOTO_SIZES, type PhotoSize } from "./photo";

// Redraws a photo that didn't come through our own page (PP-375): one from a
// website or an AI app. Only the picture survives: no metadata, no location,
// nothing hidden after it. What's stored is always a file we made.

/** Why a picture can't be used, in words for the AI app and its user. */
export class PictureError extends Error {}

/** Smaller than this is an icon, not a photo. */
const MIN_SIDE = 200;
/** A small file can hold a picture that needs far more memory than this allows. */
const MAX_PIXELS = 60_000_000;

const NOT_A_PHOTO = "That isn't a JPEG, PNG or WebP photo, or it's damaged.";

/** By its first bytes, so nothing else ever reaches the image library. What it's called isn't trusted. */
function isPhoto(file: Buffer): boolean {
  const starts = (...bytes: number[]) => bytes.every((byte, i) => file[i] === byte);
  return (
    starts(0xff, 0xd8, 0xff) ||
    starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ||
    (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP")
  );
}

export async function processPicture(file: Buffer): Promise<Record<PhotoSize, Buffer>> {
  if (!isPhoto(file)) throw new PictureError(NOT_A_PHOTO);
  const draw = (size: PhotoSize) =>
    sharp(file, { limitInputPixels: MAX_PIXELS })
      .autoOrient()
      .resize({ width: PHOTO_SIZES[size], height: PHOTO_SIZES[size], fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .webp({ quality: 82 })
      .toBuffer();
  let small = false;
  try {
    const { width, height } = await sharp(file, { limitInputPixels: MAX_PIXELS }).metadata();
    small = Math.min(width, height) < MIN_SIDE;
    if (!small) return { full: await draw("full"), small: await draw("small") };
  } catch {
    throw new PictureError(NOT_A_PHOTO);
  }
  throw new PictureError(`That picture is too small. Use one at least ${MIN_SIDE} pixels on each side.`);
}
