import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { householdMembers } from "./households";
import { recipes } from "./recipes";

// Photos of recipes (PP-373). The files are private, in Vercel Blob
// (src/photos/store.ts); a row here is what makes one a recipe's photo. Kept
// apart from the imported file, like the household's other data about a
// recipe, so re-importing leaves the photo alone.

// One row for each recipe with a photo.
export const recipePhotos = pgTable(
  "recipe_photos",
  {
    recipeId: uuid("recipe_id")
      .primaryKey()
      .references(() => recipes.id, { onDelete: "cascade" }),
    /** The files' name, new for every photo, so a browser can keep one for good. */
    version: uuid("version").notNull(),
    format: text("format", { enum: ["webp", "jpg"] }).notNull(),
    addedBy: text("added_by").references(() => users.id, { onDelete: "set null" }),
    addedAt: timestamp("added_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (photo) => [check("recipe_photos_format", sql`${photo.format} in ('webp', 'jpg')`)],
);

// Lets an AI app send one photo for one recipe, once, for a few minutes
// (PP-375). Belongs to a membership, like the AI apps' other access
// (connections.ts), so it ends when the person leaves the household.
export const recipePhotoUploads = pgTable(
  "recipe_photo_uploads",
  {
    /** SHA-256 of the secret, in hex. */
    secretHash: text("secret_hash").primaryKey(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    householdId: uuid("household_id").notNull(),
    userId: text("user_id").notNull(),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (upload) => [
    foreignKey({
      name: "recipe_photo_uploads_member_fk",
      columns: [upload.householdId, upload.userId],
      foreignColumns: [householdMembers.householdId, householdMembers.userId],
    }).onDelete("cascade"),
    index("recipe_photo_uploads_member").on(upload.householdId, upload.userId),
    index("recipe_photo_uploads_recipe").on(upload.recipeId),
  ],
);

// Folders of photo files to look through later, for files nothing uses any
// more (src/data/photo-tidy.ts). No foreign keys, on purpose: a row has to
// outlive the recipe or household it's about.
export const recipePhotoTidies = pgTable(
  "recipe_photo_tidies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    /** Null for everything the household had, once it's deleted. */
    recipeId: uuid("recipe_id"),
    dueAt: timestamp("due_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (tidy) => [index("recipe_photo_tidies_due").on(tidy.dueAt)],
);
