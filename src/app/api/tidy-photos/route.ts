import { tidyPhotos } from "@/data";

export const maxDuration = 60;

/**
 * Deletes photo files nothing uses any more (PP-373). Vercel calls it once a
 * day (`crons` in vercel.json), with no session. It doesn't need a secret: it
 * takes nothing from the request, says nothing back, and only does what's
 * already due, so anyone else calling it changes nothing.
 */
export async function GET() {
  await tidyPhotos();
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
