CREATE TABLE "recipe_photo_tidies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"recipe_id" uuid,
	"due_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "recipe_photo_tidies_due" ON "recipe_photo_tidies" USING btree ("due_at");