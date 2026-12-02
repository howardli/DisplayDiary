import { Fragment, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PencilIcon, TagIcon } from "lucide-react";
import { cn } from "cn";
import { currencySymbol, fromMinorUnits } from "@/components/item-form/form-state";
import { DeleteItemButton } from "@/components/delete-item-button";
import { PageHeading } from "@/components/page-bits";
import { PhotoGallery, type GalleryPhoto } from "@/components/photo-gallery";
import { slotRatioFor } from "@/lib/images/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isFreeCategory } from "@/lib/categories/model";
import type { Media } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import {
  FORMAT_LABELS,
  RELATION_TYPES,
  badgeLabels,
  defaultFieldLabel,
  isFormat,
  layerFields,
  valueLabels,
  type Format,
  type Layer,
  type TemplateDef,
} from "@/lib/templates/registry";
import { buildUrl } from "@/lib/items/filters";
import { getItemDetail, type ItemDetail } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";
import { TemplateSet, templateOf } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";

export const metadata: Metadata = {
  title: "藏品详情",
};

// 徽标平时只有 24 点高；触屏上高一点，点得中
const badgeTouch = "pointer-coarse:min-h-8";

/** 相册里的一张图：编号和它自己的像素尺寸。放大查看时取哪一档，由图片自己的记录决定。 */
function galleryPhoto({ id, width, height, originalKey, mediumKey }: Media): GalleryPhoto {
  return { id, width, height, originalIsMedium: originalKey === mediumKey };
}

export default function ItemPage({ params }: PageProps<"/items/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <ItemContent params={params} />
    </Suspense>
  );
}

async function ItemContent({ params }: { params: Promise<{ id: string }> }) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const { id } = await params;
  const spaceId = await getDefaultSpaceId();
  const [detail, templates] = await Promise.all([
    getItemDetail(spaceId, id),
    listTemplates(spaceId),
  ]);
  if (!detail) notFound();

  const { item, work, edition } = detail;
  // 没有照片时显示的封面：版本的官方封面，版本没有再用作品的
  const fallback = detail.editionCover ?? detail.workCover;
  // 所在的类别用的模板。自由添加的没有
  const template = templateOf(new TemplateSet(templates).forCategory(detail.category));
  // 画框的形状跟着类别用的模板走，和列表里这个类别的栏位一个形状
  const slot = slotRatioFor(template?.id);
  const format: Format | null = isFormat(edition?.attributes.format)
    ? edition.attributes.format
    : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:gap-10 sm:px-6 sm:py-8 lg:flex-row lg:gap-14 lg:px-8">
      {/* 图片占左边的一半，画框在这一栏里居中。外面这一层是容器：手机上画框按它的宽度来定多大 */}
      <div className="@container flex min-w-0 flex-col lg:w-1/2">
        <PhotoGallery
          photos={detail.photos.map(galleryPhoto)}
          fallback={fallback ? galleryPhoto(fallback) : null}
          title={item.title}
          slot={slot}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5 sm:gap-7">
        {/* 类别像一张小标签，放在标题上面。自由添加的没有类别，就不放 */}
        <PageHeading
          title={item.title}
          backHref="/"
          kicker={detail.category && !isFreeCategory(detail.category) ? detail.category.name : undefined}
          // 标题是外文原名时，靠别名（中文名、简称）认
          subtitle={work && work.aliases.length > 0 ? work.aliases.join(" / ") : undefined}
        >
          <Button variant="ghost" asChild>
            <Link href={`/items/${item.id}/edit`}>
              <PencilIcon />
              编辑
            </Link>
          </Button>
          <DeleteItemButton itemId={item.id} title={item.title} />
        </PageHeading>

        {/* 形态、版本上的小标签、所在的区和标签排成一行。触屏上徽标高一点，手指才点得中 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 已经不在手里的，标题下面第一眼就是它 */}
          {item.lostAt && (
            <Badge className={cn("bg-foreground text-background", badgeTouch)}>
              已失去 {item.lostAt}
            </Badge>
          )}
          {format && (
            <Badge
              variant={format === "digital" ? "secondary" : "outline"}
              className={badgeTouch}
            >
              {FORMAT_LABELS[format]}
            </Badge>
          )}
          {template &&
            badgeLabels(template, edition?.attributes).map((badge) => (
              <Badge key={badge} variant="outline" className={badgeTouch}>
                {badge}
              </Badge>
            ))}
          {/* 放进了展示区的话，点一下回到首页上它所在的那个区 */}
          {detail.area && (
            <Badge asChild variant="secondary" className={badgeTouch}>
              <Link href={`/#area-${detail.area.id}`}>{detail.area.name}</Link>
            </Badge>
          )}
          {/* 点一下标签，到首页看打着同一个标签的藏品 */}
          {detail.tags.map((tag) => (
            <Badge key={tag.id} asChild variant="secondary" className={badgeTouch}>
              <Link href={buildUrl("/", { tag: tag.name })}>
                <TagIcon />
                {tag.name}
              </Link>
            </Badge>
          ))}
        </div>

        {/* 目录里的资料、自己记的、入手和去向排成一张表，没填的不显示 */}
        <Facts
          rows={[
            // 版本层空着的模板（手办这类）没有版本的信息
            ...(template?.hasEdition
              ? [
                  ...layerRows(detail, "work", template),
                  ...layerRows(detail, "edition", template),
                ]
              : []),
            ...layerRows(detail, "item", template),
            ...customRows(detail.item.attributes.custom),
            ...commonRows(detail),
          ]}
        />

        {work && detail.outgoing.length + detail.incoming.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="label-caps">相关作品</h2>
            <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
              {detail.outgoing.map((relation) => (
                <li key={`out-${relation.type}-${relation.workId}`}>
                  {labelOf(relation.type, "label")}：
                  <RelatedWork title={relation.title} />
                </li>
              ))}
              {detail.incoming.map((relation) => (
                <li key={`in-${relation.type}-${relation.workId}`}>
                  {labelOf(relation.type, "inverseLabel")}：
                  <RelatedWork title={relation.title} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {detail.editionUseCount > 1 && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            还有 {detail.editionUseCount - 1} 个藏品用的是同一个版本，
            <Link
              href={buildUrl("/", { q: item.title })}
              className="ml-1 rounded-lg text-foreground underline decoration-gold/60 underline-offset-4 outline-none transition-colors hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              看一看
            </Link>
            。
          </p>
        )}
      </div>
    </main>
  );
}

/** 某一层的字段里填了内容的那些。template 是这件藏品所在类别用的模板。 */
function layerRows(
  detail: ItemDetail,
  layer: Layer,
  template: TemplateDef | undefined,
): [string, string][] {
  if (!template) return [];
  const format = isFormat(detail.edition?.attributes.format)
    ? detail.edition.attributes.format
    : undefined;
  const attributes =
    layer === "work"
      ? detail.work?.attributes
      : layer === "edition"
        ? detail.edition?.attributes
        : detail.item.attributes;
  if (!attributes) return [];

  return layerFields(template, layer, format).flatMap((field) => {
    const values = valueLabels(field, attributes[field.key]).filter(Boolean);
    return values.length > 0 ? [[field.label, values.join("、")] as [string, string]] : [];
  });
}

// 自己补充的"名称 – 值"存在 custom 这个键里
function customRows(value: unknown): [string, string][] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    typeof entry === "object" && entry !== null &&
    typeof entry.name === "string" && entry.name.trim() !== "" &&
    typeof entry.value === "string"
      ? [[entry.name, entry.value] as [string, string]]
      : [],
  );
}

function commonRows({ item }: ItemDetail): [string, string][] {
  const rows: [string, string][] = [];
  if (item.acquiredAt) rows.push([defaultFieldLabel("acquiredAt"), item.acquiredAt]);
  if (item.lostAt) rows.push([defaultFieldLabel("lostAt"), item.lostAt]);
  if (item.price !== null) {
    rows.push([
      "价格",
      `${currencySymbol(item.currency)} ${fromMinorUnits(item.price, item.currency)}`,
    ]);
  }
  if (item.source) rows.push(["来源", item.source]);
  if (item.location) rows.push(["存放位置", item.location]);
  if (item.notes) rows.push(["备注", item.notes]);
  return rows;
}

// 关系的文字取决于从哪一边看：在重制版那边，原作是"原作"；在原作那边，它是"重制版"。
function labelOf(type: string, side: "label" | "inverseLabel") {
  return RELATION_TYPES.find((relation) => relation.value === type)?.[side] ?? "相关作品";
}

// 关联的作品本身没有单独的页面，先跳到按标题搜索的结果
function RelatedWork({ title }: { title: string }) {
    return (
      <Link
        href={buildUrl("/", { q: title })}
        className="rounded-lg text-foreground underline decoration-gold/60 underline-offset-4 outline-none transition-colors hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        《{title}》
      </Link>
    );
}

/** 一张“名称：内容”的表。没有内容时整张不显示。 */
function Facts({ rows }: { rows: [string, string][] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[5.5em_1fr] gap-x-5 gap-y-1.5 text-sm leading-relaxed">
      {rows.map(([label, value], index) => (
        <Fragment key={index}>
          <dt className="whitespace-nowrap text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function DetailSkeleton() {
  return (
    <main
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:gap-10 sm:px-6 sm:py-8 lg:flex-row lg:gap-14 lg:px-8"
      aria-busy="true"
    >
      {/* 按一个最常见的 3:4 画框来占位，大小和真的一样 */}
      <div className="@container flex min-w-0 flex-col lg:w-1/2">
        <Skeleton className="mx-auto aspect-[3/4] w-full max-w-[calc(62dvh*0.75)] rounded-3xl lg:aspect-auto lg:h-[min(520px,70dvh)] lg:w-[calc(min(520px,70dvh)*0.75)]" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5 sm:gap-7">
        <Skeleton className="h-9 w-2/3 rounded-lg" />
        <Skeleton className="h-8 w-3/4 rounded-full" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </main>
  );
}
