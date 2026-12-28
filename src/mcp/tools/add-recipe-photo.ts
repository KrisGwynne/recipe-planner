import { z } from "zod";
import {
  PHOTO_UPLOAD_MINUTES,
  addRecipePhoto,
  createPhotoUpload,
  getRecipeBySlug,
  getRecipePhoto,
  photosAvailable,
  withinRateLimit,
} from "@/data";
import { fetchPicture } from "@/photos/fetch-picture";
import { PHOTO_PROBLEMS } from "@/photos/photo";
import { PictureError, processPicture } from "@/photos/process";
import { defineTool, ToolError } from "../define-tool";
import { RECIPE_PHOTO_PATH } from "../paths";
import { recipeId, recipeNotFound } from "./get-recipe";

export const addRecipePhotoTool = defineTool({
  name: "add_recipe_photo",
  title: "Add a photo to a recipe",
  description:
    "Adds a photo of the finished dish to a saved recipe that has none. It can't replace, remove or show photos. " +
    "Only use a photo the user gave you, or one from the web page the recipe came from, never one you made. " +
    "If the user's photo also shows the recipe's text, crop it to the dish first, and don't send a page that has no picture of the dish. " +
    "If the picture is on the web, send its own address as picture_url (the image, not the page it's on). " +
    "If the user sent the photo in the chat and you can run commands with the file, leave picture_url out: the answer says where to send the file. " +
    "If you can't do either, or it doesn't work, give the user add_link, which opens the recipe ready for them to add it themselves.",
  scope: "recipes:write",
  openWorld: true,
  input: z.object({
    id: recipeId,
    picture_url: z.string().max(2000).optional().describe("The https address of a JPEG, PNG or WebP picture."),
  }),
  output: z.strictObject({
    status: z
      .enum(["added", "already_has_photo", "send_file"])
      .describe("already_has_photo: nothing was changed. send_file: nothing is saved yet; send the photo as `upload` says."),
    url: z.string().describe("The recipe."),
    add_link: z.string().nullable().describe("For the user: opens the recipe ready to add a photo. Null when it has one."),
    upload: z
      .strictObject({
        url: z.string(),
        method: z.literal("POST"),
        authorization: z.string().describe("Send this as the Authorization header."),
        expires_in_minutes: z.number(),
        instructions: z.string(),
      })
      .nullable()
      .describe("For send_file: where to send the photo's file. Works once, for this recipe only."),
  }),
  async run({ ctx, origin }, { id, picture_url }) {
    const recipe = await getRecipeBySlug(ctx, id);
    if (!recipe) throw new ToolError(recipeNotFound(id));
    if (!photosAvailable()) throw new ToolError("Recipe planner can't keep photos at the moment.");

    const url = `${origin}/recipes/${recipe.slug}`;
    const hasPhoto = { status: "already_has_photo" as const, url, add_link: null, upload: null };
    if (await getRecipePhoto(ctx, recipe.id)) return hasPhoto;
    const addLink = `${url}?photo=add`;

    if (picture_url === undefined) {
      const secret = await createPhotoUpload(ctx, recipe.id);
      if (!secret) throw new ToolError(recipeNotFound(id));
      return {
        status: "send_file" as const,
        url,
        add_link: addLink,
        upload: {
          url: `${origin}${RECIPE_PHOTO_PATH}`,
          method: "POST" as const,
          authorization: `Bearer ${secret}`,
          expires_in_minutes: PHOTO_UPLOAD_MINUTES,
          instructions:
            "Send the photo's bytes as the whole request body, e.g. with curl --data-binary @photo.jpg. JPEG, PNG or WebP, up to 4 MB: " +
            "make a bigger one smaller first. If your sandbox can't reach this address, give the user add_link instead.",
        },
      };
    }

    if (!(await withinRateLimit(ctx.userId, "photo"))) throw new ToolError(PHOTO_PROBLEMS.limit);
    try {
      const files = await processPicture(await fetchPicture(picture_url));
      if (!(await addRecipePhoto(ctx, recipe.id, files))) return hasPhoto;
    } catch (error) {
      if (error instanceof PictureError) {
        throw new ToolError(`${error.message} The photo wasn't added. The user can add one themselves here: ${addLink}`);
      }
      throw error;
    }
    return { status: "added" as const, url, add_link: null, upload: null };
  },
});
