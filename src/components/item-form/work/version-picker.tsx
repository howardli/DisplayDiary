"use client";

// 录入时的“你手里的是哪一个？”：一个作品的全部版本，一张卡片一个，点一下就选中。
// 目录里的版本在前，自己填的在后，各带一行小标题，一眼分得开哪些是标准资料。
import { Fragment, useEffect, useState } from "react";
import { PlusIcon } from "lucide-react";
import { cn } from "cn";
import { fetchEditions } from "@/lib/api/lookup";
import { mediaUrl } from "@/lib/images/url";
import { EDITION_LABELS } from "@/lib/items/source";
import type { EditionLookup } from "@/lib/items/types";
import { filterChoices, filterField, matchesFilter } from "@/lib/items/version-order";
import type { TemplateDef } from "@/lib/templates/definition";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChipRadioGroup } from "@/components/item-form/form-bits";
import { editionTileLines } from "./work-summary";

// 版本超过这么多个时，上面出一排筛选标签
const FILTER_FROM = 8;

interface VersionPickerProps {
  workId: string;
  // 这个作品用的模板。卡片上写什么、按什么筛，都看它
  template?: TemplateDef;
  // 页面已经读好的列表。不给的话自己去取
  editions?: EditionLookup[];
  onPick: (edition: EditionLookup) => void;
  // 自己填一个新版本。带上的清单是它现在列着的版本，都能照着填。不给就没有这一格（编辑时只是换到别的版本上）
  onNew?: (editions: EditionLookup[]) => void;
}

type Loaded =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; editions: EditionLookup[] };

const tileClass =
  "group flex min-w-0 flex-col gap-2 rounded-2xl p-2 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

/** 页面没给版本清单时自己拉取，带失败重试。换作品时调用方通过 key 重新挂载。 */
function useEditionsList(workId: string, given: EditionLookup[] | undefined) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>(
    given ? { status: "ready", editions: given } : { status: "loading" },
  );

  useEffect(() => {
    if (given) return;
    let cancelled = false;
    fetchEditions(workId)
      .then((editions) => {
        if (!cancelled) setState({ status: "ready", editions });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [workId, given, attempt]);

  const retry = () => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  };

  return { state, retry };
}

/**
 * 录入时的“你手里的是哪一个？”：一个作品的全部版本，一张卡片一个，点一下就选中。
 * 版本多的时候上面有一排筛选标签。给出 onNew 时最后一张是“没有我这一版，自己填”。
 */
export function VersionPicker({ workId, template, editions: given, onPick, onNew }: VersionPickerProps) {
  const { state, retry } = useEditionsList(workId, given);
  const [filter, setFilter] = useState<string | null>(null);

  // 自己填：把现在列着的版本都带上，它们都能照着填。还没读出来时只能是空的
  const startOwn = () => onNew?.(state.status === "ready" ? state.editions : []);

  const editions = state.status === "ready" ? state.editions : [];
  // 筛选标签：版本多、又有能筛的字段（游戏的平台、唱片的介质）时才出
  const field = template ? filterField(template) : undefined;
  const choices = field && editions.length > FILTER_FROM ? filterChoices(field, editions) : [];
  // 选中的标签在重新取数后没有了，就回到“全部”
  const current = filter && choices.some((choice) => choice.value === filter) ? filter : null;
  const shown = field ? editions.filter((edition) => matchesFilter(field, edition, current)) : editions;
  // 先算好每张卡片的两行字；只要任意一张有第二行，整组每张都留出第二行高度，同一行里的卡片才对齐
  const rows = shown.map((edition) => {
    const [first, second] = editionTileLines(template, edition);
    return { edition, first, second, name: second ? `${first} · ${second}` : first };
  });
  const showSecond = rows.some((row) => row.second !== "");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm leading-relaxed font-medium">你手里的是哪一个？</p>
        {state.status === "ready" && (
          <p className="shrink-0 text-xs text-muted-foreground">{editions.length} 个版本</p>
        )}
      </div>

      {choices.length > 1 && (
        <ChipRadioGroup
          label="筛选版本"
          tracked={false}
          options={[
            { key: "__all__", value: null, label: "全部" },
            ...choices.map((choice) => ({ key: choice.label, value: choice.value, label: choice.label })),
          ]}
          value={current}
          onChange={setFilter}
        />
      )}

      {state.status === "loading" && (
        <div aria-label="版本" role="status" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex flex-col gap-2 p-2">
              <Skeleton className="aspect-[3/4] w-full rounded-2xl" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
          <span className="sr-only">正在读版本</span>
        </div>
      )}

      {state.status === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          版本没有读出来。
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            再试一次
          </Button>
          {onNew && (
            <Button type="button" size="sm" variant="ghost" onClick={startOwn}>
              没有我这一版，自己填
            </Button>
          )}
        </div>
      )}

      {state.status === "ready" && (
        <div role="group" aria-label="版本" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {rows.map(({ edition, first, second, name }, index) => {
            // 换了来源就出一行小标题（目录里的排在自己填的前面，见 lookup-editions.ts 的 lookupWorkEditions）
            const headed = index === 0 || rows[index - 1].edition.source !== edition.source;
            return (
              <Fragment key={edition.editionId}>
                {headed && (
                  <p className="col-span-full text-xs leading-relaxed text-muted-foreground">
                    {EDITION_LABELS[edition.source]}
                  </p>
                )}
                <EditionTile
                  edition={edition}
                  name={name}
                  first={first}
                  second={second}
                  showSecond={showSecond}
                  onPick={onPick}
                />
              </Fragment>
            );
          })}
          {onNew && (
            // 和版本卡片用同一个 3:4 封面框和底部文字占位：跟版本并排或自己另起一行时，上下边都对齐
            <button
              type="button"
              onClick={startOwn}
              className={cn(tileClass, "active:scale-[0.99]")}
            >
              <span className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground transition-[border-color,background-color,color] group-hover:border-gold/50 group-hover:bg-gold/[0.04] group-hover:text-foreground">
                <span className="grid size-9 place-items-center rounded-full bg-foreground/[0.06] text-foreground transition-colors group-hover:bg-gold/15 group-hover:text-gold">
                  <PlusIcon className="size-4.5" />
                </span>
                没有我这一版，自己填
              </span>
              <span aria-hidden="true" className={showSecond ? "h-9.5" : "h-5"} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 一个版本的一张卡片：封面（没有封面时是一块底色），右上角写着已经有几件，下面两行字（见 editionTileLines）。 */
function EditionTile({
  edition,
  name,
  first,
  second,
  showSecond,
  onPick,
}: {
  edition: EditionLookup;
  // 读屏软件念的名字：两行字合成一句
  name: string;
  first: string;
  second: string;
  // 这一组里只要有任意一张有第二行，每张都留出同一高度的第二行，卡片才对齐
  showSecond: boolean;
  onPick: (edition: EditionLookup) => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={() => onPick(edition)}
      className={cn(tileClass, "hover:bg-foreground/[0.04]")}
    >
      {/* 和列表里的卡片一样的底子：一圈细线、上沿一道亮边，指上去细线变成金色 */}
      <span className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-2xl bg-foreground/[0.045] p-2.5 ring-1 ring-foreground/[0.05] inset-shadow-[0_1px_0_var(--rim)] transition-[background-color,box-shadow] group-hover:bg-foreground/[0.06] group-hover:ring-gold/25">
        {edition.coverMediaId && (
          <img
            src={mediaUrl(edition.coverMediaId, "thumb")}
            alt=""
            loading="lazy"
            className="max-h-full max-w-full rounded-lg object-contain ring-1 ring-black/[0.06] shadow-cover dark:ring-white/[0.08]"
          />
        )}
        {edition.itemCount > 0 && (
          <span className="absolute top-1.5 right-1.5 rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground ring-1 ring-foreground/[0.06] backdrop-blur-md">
            已有 {edition.itemCount} 件
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-sm leading-5 font-medium">{first}</span>
        {showSecond && (
          <span className="h-4 truncate text-xs leading-4 text-muted-foreground">{second}</span>
        )}
      </span>
    </button>
  );
}
