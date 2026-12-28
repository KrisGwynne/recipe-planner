import { handlePhotoUpload } from "@/mcp/photo-upload";

/** Where an AI app sends a photo, with the one-use secret add_recipe_photo gave it (PP-375). */
export const POST = (request: Request) => handlePhotoUpload(request);
