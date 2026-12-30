CREATE TABLE "weekly_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"plain_name" text NOT NULL,
	"amount" text DEFAULT '' NOT NULL,
	"aisle" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_skips" (
	"plan_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	CONSTRAINT "weekly_skips_plan_id_item_id_pk" PRIMARY KEY("plan_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "household_members" ADD COLUMN "weekly_prompt_hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_ticks" ADD COLUMN "weekly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "weekly_items" ADD CONSTRAINT "weekly_items_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_skips" ADD CONSTRAINT "weekly_skips_plan_id_meal_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."meal_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_skips" ADD CONSTRAINT "weekly_skips_item_id_weekly_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."weekly_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_items_one_per_name" ON "weekly_items" USING btree ("household_id","plain_name");