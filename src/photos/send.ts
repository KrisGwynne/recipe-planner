import { put } from "@vercel/blob/client";
import { PHOTO_FORMAT_TYPES, type PhotoFormat, type PhotoSize } from "./photo";

/** With no progress for this long, the connection has gone. */
const STALLED_MS = 20_000;

/**
 * Sends a photo's two files from the browser straight to the store, with
 * progress from 0 to 100. Throws if it's cancelled, the connection stalls or
 * the full-size photo doesn't arrive. Without the small one, the full one is
 * shown in its place.
 */
export async function sendPhoto(
  format: PhotoFormat,
  files: Record<PhotoSize, Blob>,
  to: Record<PhotoSize, { pathname: string; token: string }>,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (percent: number) => void },
): Promise<void> {
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STALLED_MS);
  const total = files.full.size + files.small.size;
  const sent = { full: 0, small: 0 };
  let finished = false;

  const send = (size: PhotoSize) =>
    put(to[size].pathname, files[size], {
      access: "private",
      token: to[size].token,
      contentType: PHOTO_FORMAT_TYPES[format],
      abortSignal: AbortSignal.any([signal, stalled.signal]),
      onUploadProgress: ({ loaded }) => {
        // The Blob client holds some of these back and can send one after it has finished.
        if (finished) return;
        clearTimeout(timer);
        timer = setTimeout(() => stalled.abort(), STALLED_MS);
        sent[size] = Math.min(loaded, files[size].size);
        onProgress(Math.round(((sent.full + sent.small) / total) * 100));
      },
    });
  try {
    await Promise.all([send("full"), send("small").catch(() => null)]);
  } finally {
    finished = true;
    clearTimeout(timer);
  }
}
