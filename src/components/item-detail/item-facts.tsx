// 详情页右边的那几块（见 item-body.tsx）：一张“名称：内容”的表，下面是资料是谁写的、关联的作品、共用同一个版本的那几件。
// 主人看到的关联作品和“看一看”是进站内的链接；拿着分享链接来的人只看得到字（viewer="guest"）。
// 只能在服务器端渲染，不改东西。
import Link from "next/link";
import { cn } from "cn";
import { buildUrl } from "@/lib/core/url";
import type { ItemDetail } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { goldLinkClass } from "@/components/shared/link-classes";
import { commonRows, labelOf, layerRows } from "./fact-rows";
import type { Viewer } from "./presentation";

/** 一张“名称：内容”的表。没有内容时整张不显示。 */
function Facts({ rows }: { rows: [string, string][] }) {
  if (rows.length === 0) return null;
  return (
    // 一行一条，行与行之间一道很淡的细线：资料多的时候也一行行看得清
    <dl className="divide-y divide-border/70 text-sm leading-relaxed">
      {rows.map(([label, value], index) => (
        <div key={index} className="grid grid-cols-[5.5em_1fr] gap-x-5 py-2.5 first:pt-0.5 last:pb-0">
          <dt className="text-[13px] leading-6 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 资料是谁写的：目录里的是标准资料，不用标；自己录的东西、自己填的版本写明，看的人知道这份资料是谁写的。
 * who 是这位主人在这句话里的叫法：对他自己是“你”，对拿着分享链接来的人是“分享的人”。
 */
function SourceNote({
  work,
  edition,
  who,
}: {
  work: ItemDetail["work"];
  edition: ItemDetail["edition"];
  who: string;
}) {
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {[
        work?.ownerSpaceId != null ? `这样东西是${who}自己录的，不在目录里` : null,
        edition?.ownerSpaceId != null ? `版本资料是${who}自己填的` : null,
      ]
        .filter(Boolean)
        .join("；")}
      。
    </p>
  );
}

/** 关联的作品本身没有单独的页面：主人点它，跳到按标题搜索的结果；来的人只看到名字。 */
function RelatedWork({ title, viewer }: { title: string; viewer: Viewer }) {
  if (viewer === "guest") return <>《{title}》</>;
  return (
    <Link
      href={buildUrl("/", { q: title })}
      className={cn(goldLinkClass, "rounded-lg transition-colors")}
    >
      《{title}》
    </Link>
  );
}

/** 关联的作品，从两边看都列上。 */
function RelatedWorks({ detail, viewer }: { detail: ItemDetail; viewer: Viewer }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="label-caps">关联</h2>
      <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
        {detail.outgoing.map((relation) => (
          <li key={`out-${relation.type}-${relation.workId}`}>
            {labelOf(relation.type, "label")}：
            <RelatedWork title={relation.title} viewer={viewer} />
          </li>
        ))}
        {detail.incoming.map((relation) => (
          <li key={`in-${relation.type}-${relation.workId}`}>
            {labelOf(relation.type, "inverseLabel")}：
            <RelatedWork title={relation.title} viewer={viewer} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 还有几个藏品用的是同一个版本：说一声。主人那边还附一个去看的链接（按这件藏品的标题搜）。 */
function SharedEditionNote({ detail, viewer }: { detail: ItemDetail; viewer: Viewer }) {
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      还有 {detail.editionUseCount - 1} 个藏品用的是同一个版本
      {viewer === "guest" ? null : (
        <>
          ，
          <Link
            href={buildUrl("/", { q: detail.item.title })}
            className={cn(goldLinkClass, "ml-1 rounded-lg transition-colors")}
          >
            看一看
          </Link>
        </>
      )}
      。
    </p>
  );
}

/** 藏品的资料：一张表，加上来源、关联、共用同一个版本的那几件。template 是这件藏品所在类别用的模板。 */
export function ItemFacts({
  detail,
  template,
  viewer = "owner",
}: {
  detail: ItemDetail;
  template: TemplateDef;
  viewer?: Viewer;
}) {
  return (
    <>
      <Facts
        rows={[
          // 版本层空着的模板（手办这类）没有版本的信息
          ...(template.hasEdition
            ? [
                ...layerRows(detail, "work", template),
                ...layerRows(detail, "edition", template),
              ]
            : []),
          // 藏品层是自己加的字段
          ...layerRows(detail, "item", template),
          ...commonRows(detail),
        ]}
      />

      {(detail.work?.ownerSpaceId != null || detail.edition?.ownerSpaceId != null) && (
        <SourceNote
          work={detail.work}
          edition={detail.edition}
          who={viewer === "guest" ? "分享的人" : "你"}
        />
      )}

      {detail.work && detail.outgoing.length + detail.incoming.length > 0 && (
        <RelatedWorks detail={detail} viewer={viewer} />
      )}

      {detail.editionUseCount > 1 && <SharedEditionNote detail={detail} viewer={viewer} />}
    </>
  );
}
