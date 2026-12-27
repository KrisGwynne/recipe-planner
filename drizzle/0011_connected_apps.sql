CREATE TABLE "connected_app_codes" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connected_apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"client_id" text NOT NULL,
	"scopes" text[] NOT NULL,
	"access_hash" text NOT NULL,
	"access_expires_at" timestamp with time zone NOT NULL,
	"family_hash" text NOT NULL,
	"refresh_hashes" text[] NOT NULL,
	"previous_refresh_hash" text,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connected_app_codes" ADD CONSTRAINT "connected_app_codes_member_fk" FOREIGN KEY ("household_id","user_id") REFERENCES "public"."household_members"("household_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD CONSTRAINT "connected_apps_member_fk" FOREIGN KEY ("household_id","user_id") REFERENCES "public"."household_members"("household_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connected_app_codes_member" ON "connected_app_codes" USING btree ("household_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connected_apps_access_hash" ON "connected_apps" USING btree ("access_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "connected_apps_family_hash" ON "connected_apps" USING btree ("family_hash");--> statement-breakpoint
CREATE INDEX "connected_apps_member" ON "connected_apps" USING btree ("household_id","user_id");