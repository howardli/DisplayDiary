-- 模板和类别从此是两样东西：模板是一套字段，类别是录入时选的分类，每个类别用一个模板。
-- 作品按模板归档。原来类别上的 template、作品上的 category 存的就是模板名，所以这两列是改名，数据原样对得上。
CREATE TABLE "templates" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_space_id" uuid,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- 自带的三个模板。编号就是原来类别和作品上记的名字，所以要先建好，下面加外键时才对得上
INSERT INTO "templates" ("id", "name") VALUES
  ('book', '书籍'),
  ('music', '唱片'),
  ('game', '游戏');
--> statement-breakpoint
-- 一个空间在一个模板上自己定的那部分：往上加的字段、常用标签、区分不区分实体和数字。
-- 自带的模板本身不能改，所以每个空间加的记在自己名下；自己建的模板全部字段都在这里
CREATE TABLE "template_fields" (
	"template_id" text NOT NULL,
	"space_id" uuid NOT NULL,
	"has_format" boolean DEFAULT false NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"suggested_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_fields_template_id_space_id_pk" PRIMARY KEY("template_id","space_id")
);
--> statement-breakpoint
ALTER TABLE "works" RENAME COLUMN "category" TO "template_id";--> statement-breakpoint
ALTER TABLE "categories" RENAME COLUMN "template" TO "template_id";--> statement-breakpoint
DROP INDEX "works_category_idx";--> statement-breakpoint
CREATE INDEX "works_template_idx" ON "works" USING btree ("template_id");--> statement-breakpoint
-- 自由添加（other）没有模板
ALTER TABLE "categories" ALTER COLUMN "template_id" DROP NOT NULL;--> statement-breakpoint
UPDATE "categories" SET "template_id" = NULL WHERE "id" = 'other';--> statement-breakpoint
-- 还有类别在用的模板删不掉
ALTER TABLE "categories" ADD CONSTRAINT "categories_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "works" ADD CONSTRAINT "works_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_fields" ADD CONSTRAINT "template_fields_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_fields" ADD CONSTRAINT "template_fields_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_owner_space_id_spaces_id_fk" FOREIGN KEY ("owner_space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "templates_space_name_unique_idx" ON "templates" USING btree ("owner_space_id",lower("name"));
