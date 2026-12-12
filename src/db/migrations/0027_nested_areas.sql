DROP INDEX "areas_space_name_unique_idx";--> statement-breakpoint
DROP INDEX "areas_space_order_idx";--> statement-breakpoint
ALTER TABLE "areas" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_parent_id_areas_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."areas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "areas_root_name_unique_idx" ON "areas" USING btree ("space_id",lower("name")) WHERE "areas"."parent_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "areas_child_name_unique_idx" ON "areas" USING btree ("space_id","parent_id",lower("name")) WHERE "areas"."parent_id" is not null;--> statement-breakpoint
CREATE INDEX "areas_space_parent_order_idx" ON "areas" USING btree ("space_id","parent_id","sort_order");--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_not_self_parent_check" CHECK ("areas"."parent_id" is null or "areas"."parent_id" <> "areas"."id");