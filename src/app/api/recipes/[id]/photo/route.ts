import { openRecipePhoto, requireHousehold } from "@/data";
import { PHOTO_FORMAT_TYPES } from "@/photos/photo";

/**
 * A recipe's photo (PP-373), for its household only: the files are private,
 * so this is the only way to one. `?size=small` is the one for cards. `v` is
 * the photo's version: while it's the recipe's current one the browser may
 * keep the photo, since a new photo gets a new version. Its type is one of our two and
 * nosniff holds browsers to it, so it's never run as a page.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/recipes/[id]/photo">) {
  const { ctx } = await requireHousehold();
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const photo = await openRecipePhoto(ctx, id, query.get("size") === "small" ? "small" : "full");
  // The same for no photo, no recipe and another household's recipe.
  if (!photo) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(photo.stream, {
    headers: {
      "Content-Type": PHOTO_FORMAT_TYPES[photo.format],
      "Cache-Control": query.get("v") === photo.version ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
