CREATE TABLE "external_ids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"work_id" uuid,
	"edition_id" uuid,
	"raw" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_ids_single_owner_check" CHECK (num_nonnulls("external_ids"."work_id", "external_ids"."edition_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "media" DROP CONSTRAINT "media_single_owner_check";--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "space_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "work_id" uuid;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "popularity" integer;--> statement-breakpoint
ALTER TABLE "external_ids" ADD CONSTRAINT "external_ids_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_ids" ADD CONSTRAINT "external_ids_edition_id_editions_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."editions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_ids_source_external_unique_idx" ON "external_ids" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "external_ids_work_idx" ON "external_ids" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "external_ids_edition_idx" ON "external_ids" USING btree ("edition_id");--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_work_idx" ON "media" USING btree ("work_id");--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_single_owner_check" CHECK (num_nonnulls("media"."item_id", "media"."edition_id", "media"."work_id") <= 1);