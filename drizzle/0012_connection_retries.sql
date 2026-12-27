DROP INDEX "access_keys_member";--> statement-breakpoint
DROP INDEX "connected_apps_access_hash";--> statement-breakpoint
-- Production has no rows yet, but previews may: fill the new columns in before requiring them.
ALTER TABLE "access_keys" ADD COLUMN "slot" integer;--> statement-breakpoint
UPDATE "access_keys" SET "slot" = n."slot" FROM (SELECT "id", row_number() OVER (PARTITION BY "household_id", "user_id" ORDER BY "created_at", "id") AS "slot" FROM "access_keys") n WHERE n."id" = "access_keys"."id";--> statement-breakpoint
ALTER TABLE "access_keys" ALTER COLUMN "slot" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "access_hashes" text[];--> statement-breakpoint
UPDATE "connected_apps" SET "access_hashes" = ARRAY["access_hash"];--> statement-breakpoint
ALTER TABLE "connected_apps" ALTER COLUMN "access_hashes" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "previous_refresh_hashes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "access_keys_slot" ON "access_keys" USING btree ("household_id","user_id","slot");--> statement-breakpoint
CREATE INDEX "connected_apps_access_hashes" ON "connected_apps" USING gin ("access_hashes");--> statement-breakpoint
ALTER TABLE "connected_apps" DROP COLUMN "access_hash";--> statement-breakpoint
ALTER TABLE "connected_apps" DROP COLUMN "previous_refresh_hash";