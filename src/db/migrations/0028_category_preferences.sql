CREATE TABLE "category_preferences" (
	"category_id" text NOT NULL,
	"space_id" uuid NOT NULL,
	"sort_order" integer,
	"hidden" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_preferences_category_id_space_id_pk" PRIMARY KEY("category_id","space_id")
);
--> statement-breakpoint
DROP INDEX "email_tokens_user_idx";--> statement-breakpoint
ALTER TABLE "category_preferences" ADD CONSTRAINT "category_preferences_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_preferences" ADD CONSTRAINT "category_preferences_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "category_preferences_space_idx" ON "category_preferences" USING btree ("space_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_tokens_user_purpose_unique_idx" ON "email_tokens" USING btree ("user_id","purpose");