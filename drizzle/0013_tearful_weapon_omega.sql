CREATE TABLE "recipe_photo_uploads" (
	"secret_hash" text PRIMARY KEY NOT NULL,
	"recipe_id" uuid NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_photos" (
	"recipe_id" uuid PRIMARY KEY NOT NULL,
	"version" uuid NOT NULL,
	"format" text NOT NULL,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_photos_format" CHECK ("recipe_photos"."format" in ('webp', 'jpg'))
);
--> statement-breakpoint
ALTER TABLE "recipe_photo_uploads" ADD CONSTRAINT "recipe_photo_uploads_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_photo_uploads" ADD CONSTRAINT "recipe_photo_uploads_member_fk" FOREIGN KEY ("household_id","user_id") REFERENCES "public"."household_members"("household_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_photos" ADD CONSTRAINT "recipe_photos_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_photos" ADD CONSTRAINT "recipe_photos_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_photo_uploads_member" ON "recipe_photo_uploads" USING btree ("household_id","user_id");--> statement-breakpoint
CREATE INDEX "recipe_photo_uploads_recipe" ON "recipe_photo_uploads" USING btree ("recipe_id");