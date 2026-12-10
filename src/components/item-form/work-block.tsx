"use client";

// 作品定了下来的那一块：一张作品卡——封面、标题、一行关键资料、来自哪儿，底下是版本那一行；
// 下面按情况是挑版本的卡片（或者编辑时换成别的版本）。
// 新建时选中了现成的、编辑时挂着作品和版本的，都画成这张卡：一眼看得出收的是哪一样、是哪个版本，别的都不用管。
import Link from "next/link";
import { cn } from "cn";
import { goldLinkClass, mutedLinkClass } from "@/components/shared/link-classes";
import { mediaUrl } from "@/lib/images/url";
import { FORMAT_LABELS, type TemplateDef } from "@/lib/templates/definition";
import { attrLabel, badgeLabels, editionSummary } from "@/lib/templates/values";
import { workNames } from "@/lib/works/names";
import { Label } from "@/components/ui/label";
import type { EditionLookup } from "@/lib/items/types";
import type { FormLayout } from "./form-layout";
import { baseOf, type EditionBase, type FormInitial, type FormState } from "./form-state";
import { VersionPicker } from "@/components/item-form/work/version-picker";

// 表单里记着的是“选中的作品”的中文名和别名，字段名前面带着 work；交给 workNames 之前先对上名字
const formWorkNames = (form: FormState): string[] =>
  workNames({ chineseName: form.workChineseName, aliases: form.workAliases });

/**
 * 作品卡上标题下面的一行：作者或艺术家、开发商、流派这些作品自己的资料。
 * 版本的关键信息（平台、介质、发行日期、厂牌）归卡片底下版本那一行说（见 VersionLine），这里不再写一遍；
 * 版本层没有字段的模板没有那一行，才挪到这里来。
 */
function identitySummary(
  template: TemplateDef,
  work: Record<string, unknown>,
  edition: Record<string, unknown>,
  withVersionLine: boolean,
) {
  return [
    ...template.work
      .filter((field) => field.kind === "text")
      .map((field) => attrLabel(template, "work", work, field.key)),
    ...(withVersionLine
      ? []
      : [
          ...badgeLabels(template, edition),
          ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
        ]),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 卡片上说明“它来自哪儿”的一行小字。能不能改只看它（见 src/lib/items/source.ts）：
 * 目录里的东西和版本资料由目录维护，这里只填自己记的；自己录的随时能改。
 */
function sourceLine(form: FormState, choosing: boolean): string {
  const thing =
    form.workSource === "catalog" ? "来自公共目录" : form.workSource === "own" ? "这样东西是你自己录的" : "";
  const edition = choosing
    ? ""
    : form.mode === "underWork"
      ? "新填的版本"
      : form.editionSource === "own"
        ? "版本是你填的"
        : "";
  return [thing, edition].filter(Boolean).join(" · ");
}

interface WorkCardProps {
  template: TemplateDef;
  form: FormState;
  layout: FormLayout;
  // 去别的页面重新搜的地址，照片和名字跟着走
  searchLink: string;
  // 编辑自己录的东西时改它的名字
  changeTitle: (title: string) => void;
  // 卡片底下的一行：现在用的是哪个版本、怎么换
  children?: React.ReactNode;
}

/**
 * 选中的作品：封面、标题、中文名和别名、关键信息，还有它来自哪儿。
 * 编辑自己录的东西时，标题在卡片上直接改；目录里的只能看。
 */
export function WorkCard({ template, form, layout, searchLink, changeTitle, children }: WorkCardProps) {
  const { choosing, editing } = layout;
  // 中文名和别名放在标题下面，只用来认这是哪个作品
  const names = formWorkNames(form).join(" / ");
  const summary = identitySummary(template, form.work, form.edition, layout.editionStep);
  const source = sourceLine(form, choosing);
  // 编辑一件自己录的东西：名字在卡片上改。挑版本的那一步先不改
  const renameable = editing && !choosing && form.workSource === "own";
  const titleClass = "font-serif text-xl leading-snug font-medium tracking-wide sm:text-2xl";
  // 你已经收过几份这个版本：说一声，想看就能点回去。再录一份也没关系
  const count = form.mode === "existing" ? (form.existingUse?.count ?? 0) : 0;

  return (
    <div
      data-slot="work-card"
      className="motion-safe:rise-in relative flex gap-4 rounded-3xl bg-card p-4 shadow-[0_30px_70px_-42px_rgba(0,0,0,0.75)] ring-1 ring-border/80 sm:gap-6 sm:p-6"
    >
      {/* 封面。没有封面时留一块同样大的地方，正中是首字 */}
      <span className="flex h-28 w-20 shrink-0 items-center justify-center sm:h-44 sm:w-32">
        {form.coverMediaId ? (
          <img
            src={mediaUrl(form.coverMediaId, "medium")}
            alt=""
            className="max-h-full w-auto max-w-full rounded-md object-contain drop-shadow-[0_18px_18px_rgba(0,0,0,0.45)]"
          />
        ) : (
          <span className="flex size-full items-center justify-center rounded-2xl bg-foreground/[0.05] font-serif text-3xl text-muted-foreground/50 select-none">
            {form.title.trim().charAt(0) || "？"}
          </span>
        )}
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {renameable ? (
          <>
            <Label htmlFor="work-title" className="sr-only">
              标题
            </Label>
            <input
              id="work-title"
              value={form.title}
              required
              autoComplete="off"
              onChange={(event) => changeTitle(event.target.value)}
              // 看着就是卡片上的标题，指上去或者点进去才像输入框
              className={cn(
                titleClass,
                "-m-1 min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-1 outline-none transition-colors hover:bg-foreground/[0.04] focus:border-ring focus:bg-background focus:ring-3 focus:ring-ring/30",
              )}
            />
          </>
        ) : (
          <p className={titleClass}>{form.title}</p>
        )}
        {names && (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{names}</p>
        )}
        {summary && <p className="text-sm leading-relaxed text-muted-foreground">{summary}</p>}

        {/* 它来自哪儿，和一句“不是它”：都是关于这样东西的小字，并成一行。编辑时不出“不是它”，改这一件不是另录一件 */}
        {(source || !editing) && (
          <p
            data-slot="source"
            className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-relaxed text-muted-foreground"
          >
            {source}
            {source && !editing && <span aria-hidden="true">·</span>}
            {!editing && (
              <Link href={searchLink} className={cn(mutedLinkClass, "decoration-gold/60")}>
                不是它？重新搜
              </Link>
            )}
          </p>
        )}

        {count > 0 && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            已经收过 {count} 份
            {form.existingUse?.itemId && (
              <>
                {" · "}
                <Link href={`/items/${form.existingUse.itemId}`} className={goldLinkClass}>
                  看一看
                </Link>
              </>
            )}
          </p>
        )}

        {/* 版本那一行 */}
        {children}
      </div>
    </div>
  );
}

/** 现在用的是哪个版本，后面跟着换一个的办法。新录的和编辑的用的是同一行，只是换的说法不一样。 */
export function VersionLine({
  template,
  form,
  layout,
  onPickAnother,
  onSwap,
}: {
  template: TemplateDef;
  form: FormState;
  layout: FormLayout;
  // “换一个版本”“没有我这一版，自己填”
  onPickAnother: () => void;
  // 编辑时的“换成别的版本”
  onSwap: () => void;
}) {
  const { editing, format } = layout;
  // 在选中的作品下新填一个版本：没有现成的可选，只说明一句
  if (form.mode === "underWork") {
    return (
      <p
        data-slot="version-line"
        data-kind="new"
        className="mt-2 text-[13px] leading-relaxed text-muted-foreground"
      >
        这是《{form.title}》下的新版本，和它别的版本不必一样。
      </p>
    );
  }
  // 用的不是一个现成的版本（比如版本层没有字段的模板）：不出这一行
  if (form.mode !== "existing" && !(editing && form.editionId)) return null;

  // 版本的说明：平台、版本名、地区这些。什么都没记的版本写它是实体还是数字；连形态也没有的写“已有版本”
  const summary = editionSummary(template, form.edition) || (format ? FORMAT_LABELS[format] : "") || "已有版本";
  // data-kind 说的是这一行讲的是哪种版本：新录时选用的现成版本（existing），还是编辑的这一件挂着的版本（editing）
  return (
    <div
      data-slot="version-line"
      data-kind={editing ? "editing" : "existing"}
      className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-relaxed"
    >
      <span className="shrink-0 text-muted-foreground">版本</span>
      <span className="min-w-0 font-medium">{summary}</span>
      <button
        type="button"
        onClick={editing ? onSwap : onPickAnother}
        className={cn(goldLinkClass, "shrink-0 text-[13px]")}
      >
        {editing ? "换成别的版本" : form.versionCount > 1 ? "换一个版本" : "没有我这一版，自己填"}
      </button>
    </div>
  );
}

interface VersionChoiceProps {
  form: FormState;
  template: TemplateDef;
  initial: FormInitial;
  layout: FormLayout;
  newVersion: (bases?: EditionBase[]) => void;
  // 编辑时挑的是要换过去的版本
  repoint: (edition: EditionLookup) => void;
  pickEdition: (edition: EditionLookup) => void;
  keepVersion: () => void;
}

/** 挑版本的那一步：作品卡下面一排版本的卡片。换了作品就重新挂载，卡片的加载状态从头来。 */
export function VersionChoice({
  form,
  template,
  initial,
  layout,
  newVersion,
  repoint,
  pickEdition,
  keepVersion,
}: VersionChoiceProps) {
  const { choosing, editing } = layout;
  if (!choosing || !form.workId) return null;
  return (
    <div className="motion-safe:rise-in flex flex-col gap-3">
      <VersionPicker
        key={form.workId}
        workId={form.workId}
        template={template}
        // 从添加页进来时页面已经把版本读好了；后来在表单里另选的作品没有
        editions={initial.workId === form.workId ? initial.editions : undefined}
        onPick={editing ? repoint : pickEdition}
        // 编辑时只是换到别的版本上，不在这里新填一个
        onNew={editing ? undefined : (editions) => newVersion(editions.map(baseOf))}
      />
      {editing && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            换到形态不一样的版本上，照片和藏品这一层的字段按新形态重来。
          </p>
          <button
            type="button"
            onClick={keepVersion}
            className="rounded text-[13px] text-muted-foreground underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            不换了
          </button>
        </div>
      )}
    </div>
  );
}
