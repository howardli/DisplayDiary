"use client";

// 标题输入框的联想列表里的行（见 title-picker.tsx）：小封面、两种行的样子、已经录过的作品那一行。
import { ChevronRightIcon } from "lucide-react";
import { workNames } from "@/lib/works/names";
import { mediaUrl } from "@/lib/images/url";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";

/** 联想列表里的小封面。没有封面的留一块同样大的空位，让书名对齐。 */
function Thumb({ mediaId }: { mediaId: string | null }) {
  return (
    <span className="flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-foreground/[0.05]">
      {mediaId && (
        <img
          src={mediaUrl(mediaId, "thumb")}
          alt=""
          className="h-full w-full object-contain"
        />
      )}
    </span>
  );
}

export const rowClass =
  "flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted";
// 贴在列表最底下那一行（新建，或者给已有的加一个自己的版本）。和结果隔开的那道线在包着它们的那一层上（见 suggest-list.tsx 的 NewRow）
export const newRowClass =
  "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left outline-none hover:bg-muted focus-visible:bg-muted";

/**
 * 已经录过的作品占一行，同一样东西只占一行。只有一个版本的，点一下就选用它；
 * 有好几个版本的，进了表单再挑是哪一个（见 onPickWork）。
 * 按 ISBN 打中的那一行，点的就是对上的那一版，不用再挑（见 WorkLookup 的 isbnEdition）。
 * dimmed：等新结果时留着的是上一次的结果，淡淡地显示，看得出它们马上要换
 */
export function WorkRow({
  work,
  kind,
  dimmed = false,
  onPickEdition,
  onPickWork,
}: {
  work: WorkLookup;
  dimmed?: boolean;
  // 跨着所有模板找的时候，每行后面标明是哪一类。只在一个模板里找时不用标
  kind: string | null;
  onPickEdition: (edition: EditionLookup) => void;
  onPickWork: (work: WorkLookup) => void;
}) {
  const edition = work.isbnEdition ?? work.onlyEdition;
  // 第二行的开头，依次是：按 ISBN 对上的写明；名字对不上、按基本信息里的某一项（作者、开发商这些）找到的，写明是哪一项；
  // 标题是外文原名，靠中文名和别名认出来是哪个作品；自己录的东西不在目录里，也写明
  const names = workNames(work);
  const lead = [
    ...(work.isbnEdition ? ["ISBN 对上了"] : []),
    ...(work.matchedBasic ? [work.matchedBasic] : []),
    ...(names.length > 0 ? [names.join(" / ")] : []),
    ...(work.source === "own" ? ["自己录的"] : []),
  ];
  const head = lead.length > 0 ? `${lead.join(" · ")} · ` : "";

  if (edition) {
    // 只有一个版本：这一行就是它，点一下直接选用
    return (
      <li role="option" aria-selected={false} className={dimmed ? "opacity-60" : undefined}>
        <button
          type="button"
          onMouseDown={(event) => {
            event.preventDefault();
            onPickEdition(edition);
          }}
          className={rowClass}
        >
          <Thumb mediaId={edition.coverMediaId} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium">{work.title}</span>
            <span className="truncate text-xs text-muted-foreground">
              {head}
              {edition.summary || "已有版本"}
              {" · "}
              {edition.itemCount} 个藏品
            </span>
          </span>
          {kind && (
            <span className="shrink-0 text-xs text-muted-foreground">{kind}</span>
          )}
          {/* 多版本那一行最右边有右箭头；跨类别混排时这里留出同宽空位，让类别名上下对齐 */}
          {kind && <span aria-hidden="true" className="size-4 shrink-0" />}
        </button>
      </li>
    );
  }

  // 有好几个版本：进了表单再挑是哪一个
  return (
    <li role="option" aria-selected={false} className={dimmed ? "opacity-60" : undefined}>
      <button
        type="button"
        onMouseDown={(event) => {
          event.preventDefault();
          onPickWork(work);
        }}
        className={rowClass}
      >
        <Thumb mediaId={work.coverMediaId} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium">{work.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {head}
            {work.editionCount} 个版本
            {work.itemCount > 0 && ` · 已有 ${work.itemCount} 件`}
          </span>
        </span>
        {kind && (
          <span className="shrink-0 text-xs text-muted-foreground">{kind}</span>
        )}
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/70" />
      </button>
    </li>
  );
}
