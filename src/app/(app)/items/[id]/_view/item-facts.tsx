// 详情页右边的那几块（见 ../page.tsx）：一张“名称：内容”的表，下面是资料是谁写的、关联的作品、共用同一个版本的那几件。
// 只能在服务器端渲染，不改东西。
import { Fragment } from "react";
import Link from "next/link";
import { buildUrl } from "@/lib/items/filters";
import type { ItemDetail } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { commonRows, labelOf, layerRows } from "./fact-rows";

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

/** 资料是谁写的：目录里的是标准资料，不用标；自己录的东西、自己填的版本写明，看的人知道这份资料是谁写的。 */
function SourceNote({ work, edition }: { work: ItemDetail["work"]; edition: ItemDetail["edition"] }) {
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {[
        work?.ownerSpaceId != null ? "这样东西是你自己录的，不在目录里" : null,
        edition?.ownerSpaceId != null ? "版本资料是你自己填的" : null,
      ]
        .filter(Boolean)
        .join("；")}
      。
    </p>
  );
}

/** 关联的作品，从两边看都列上。 */
function RelatedWorks({ detail }: { detail: ItemDetail }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="label-caps">关联</h2>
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
  );
}

/** 还有几个藏品用的是同一个版本：说一声，附一个去看的链接（按这件藏品的标题搜）。 */
function SharedEditionNote({ detail }: { detail: ItemDetail }) {
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      还有 {detail.editionUseCount - 1} 个藏品用的是同一个版本，
      <Link
        href={buildUrl("/", { q: detail.item.title })}
        className="ml-1 rounded-lg text-foreground underline decoration-gold/60 underline-offset-4 outline-none transition-colors hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        看一看
      </Link>
      。
    </p>
  );
}

/** 藏品的资料：一张表，加上来源、关联、共用同一个版本的那几件。template 是这件藏品所在类别用的模板。 */
export function ItemFacts({ detail, template }: { detail: ItemDetail; template: TemplateDef }) {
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
        <SourceNote work={detail.work} edition={detail.edition} />
      )}

      {detail.work && detail.outgoing.length + detail.incoming.length > 0 && (
        <RelatedWorks detail={detail} />
      )}

      {detail.editionUseCount > 1 && <SharedEditionNote detail={detail} />}
    </>
  );
}
