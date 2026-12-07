"use client";

// 作品定了下来的那一组：一张作品卡；下面按情况是挑版本的卡片（或者换成别的版本）、“用的是已经录过的版本”，
// 或者一句“这是它下面的新版本”。
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { mediaUrl } from "@/lib/images/url";
import { EDITION_LABELS, THING_LABELS } from "@/lib/items/source";
import type { EditionLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { attrLabel, badgeLabels, editionSummary } from "@/lib/templates/values";
import { workNames } from "@/lib/works/names";
import type { FormLayout } from "./form-layout";
import { baseOf, type EditionBase, type FormInitial, type FormState } from "./form-state";
import { VersionPicker } from "@/components/item-form/work/version-picker";

// 表单里记着的是“选中的作品”的中文名和别名，字段名前面带着 work；交给 workNames 之前先对上名字
const formWorkNames = (form: FormState): string[] =>
  workNames({ chineseName: form.workChineseName, aliases: form.workAliases });

/** 作品卡上标题下面的一行：作者或艺术家，再加上版本的关键信息。 */
function identitySummary(
  template: TemplateDef,
  work: Record<string, unknown>,
  edition: Record<string, unknown>,
) {
  return [
    ...template.work
      .filter((field) => field.kind === "text")
      .map((field) => attrLabel(template, "work", work, field.key)),
    ...badgeLabels(template, edition),
    ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 选中的作品：封面、标题、中文名和别名、关键信息，以及它的资料是从哪儿来的、能不能改。 */
export function WorkCard({
  template,
  form,
  layout,
  searchLink,
}: {
  template: TemplateDef;
  form: FormState;
  layout: FormLayout;
  // 去别的页面重新搜的地址，照片和名字跟着走
  searchLink: string;
}) {
  const { choosing, editing } = layout;
  return (
    <>
      <div
        data-slot="work-card"
        className="flex items-start gap-4 rounded-2xl bg-foreground/[0.04] p-4"
      >
        <span className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-background">
          {form.coverMediaId && (
            <img
              src={mediaUrl(form.coverMediaId, "thumb")}
              alt=""
              className="size-full object-contain"
            />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-serif text-lg leading-snug font-medium">{form.title}</p>
          {/* 中文名和别名放在标题下面，只用来认这是哪个作品 */}
          {formWorkNames(form).length > 0 && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {formWorkNames(form).join(" / ")}
            </p>
          )}
          {identitySummary(template, form.work, form.edition) && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {identitySummary(template, form.work, form.edition)}
            </p>
          )}
          {/* 来源：东西是哪儿的、版本是哪儿的。能不能改就看它 */}
          <p className="text-xs leading-relaxed text-muted-foreground" data-slot="source">
            {form.workSource && `${THING_LABELS[form.workSource]} · `}
            {choosing
              ? "挑一个版本"
              : form.mode === "underWork"
                ? EDITION_LABELS.own
                : form.editionSource && EDITION_LABELS[form.editionSource]}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {choosing
              ? editing
                ? "挑一个要换过去的版本。"
                : "没有你这一版，就自己填。"
              : form.mode === "underWork"
                ? form.workSource === "own"
                  ? "下面填的是你自己的版本。"
                  : "来自公共目录，它的资料只能看；下面填的是你自己的版本。"
                : form.editionSource === "own"
                  ? "这是你填过的版本，资料照常能改；这里只填你自己这一份。"
                  : "来自公共目录，资料只能看不能改；这里只填你自己这一份。"}
          </p>
          <Link
            href={searchLink}
            className="self-start rounded text-xs text-muted-foreground underline decoration-gold/60 underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            不是它？重新搜
          </Link>
        </div>
      </div>

      {form.mode === "existing" && form.existingUse && form.existingUse.count > 0 && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          你已经录过 {form.existingUse.count} 份这个版本
          {form.existingUse.itemId && (
            <>
              {"，"}
              <Link
                href={`/items/${form.existingUse.itemId}`}
                className="rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                看一看
              </Link>
            </>
          )}
          。再录一份也没关系，接着往下填。
        </p>
      )}
    </>
  );
}

/** 版本那一步：挑版本（或者编辑时换成别的版本）、换一个版本，和“这是它下面的新版本”的说明。 */
export function VersionChoice({
  form,
  template,
  initial,
  layout,
  pickAnother,
  newVersion,
  repoint,
  pickEdition,
  keepVersion,
}: {
  form: FormState;
  template: TemplateDef;
  initial: FormInitial;
  layout: FormLayout;
  pickAnother: () => void;
  newVersion: (bases?: EditionBase[]) => void;
  // 编辑时挑的是要换过去的版本
  repoint: (edition: EditionLookup) => void;
  pickEdition: (edition: EditionLookup) => void;
  keepVersion: () => void;
}) {
  const { choosing, editing, editionStep } = layout;
  return (
    <>
      {choosing && form.workId && (
        <>
          <VersionPicker
            // 换了作品就重新挂载，卡片的加载状态从头来
            key={form.workId}
            workId={form.workId}
            template={template}
            // 从添加页进来时页面已经把版本读好了；后来在表单里另选的作品没有
            editions={initial.workId === form.workId ? initial.editions : undefined}
            // 编辑时挑的是要换过去的版本
            onPick={editing ? repoint : pickEdition}
            // 编辑时只是换到别的版本上，不在这里新填一个
            onNew={editing ? undefined : (editions) => newVersion(editions.map(baseOf))}
          />
          {editing && (
            <>
              <p className="text-sm leading-relaxed text-muted-foreground">
                换到形态不一样的版本上，照片和藏品这一层的字段按新形态重来。
              </p>
              <div>
                <Button type="button" size="sm" variant="ghost" onClick={keepVersion}>
                  不换了
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {form.mode === "existing" && editionStep && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
          <span className="min-w-0 flex-1">
            用的是已经录过的版本
            {editionSummary(template, form.edition) && (
              <>
                ：<span className="text-muted-foreground">{editionSummary(template, form.edition)}</span>
              </>
            )}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={pickAnother}>
            {form.versionCount > 1 ? "换一个版本" : "没有我这一版，自己填"}
          </Button>
        </div>
      )}

      {form.mode === "underWork" && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          这是《{form.title}》下的新版本，和它别的版本不必一样。
        </p>
      )}
    </>
  );
}
