"use client";

import { Fragment, useEffect, useState } from "react";
import { PlusIcon } from "lucide-react";
import { cn } from "cn";
import { filterChoices, filterField, matchesFilter } from "@/lib/items/version-order";
import { EDITION_LABELS } from "@/lib/items/source";
import { mediaUrl } from "@/lib/images/url";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { EditionLookup } from "@/lib/items/types";
import { fetchEditions } from "@/lib/api/lookup";
import { FORMAT_KEY, FORMAT_LABELS, type TemplateDef } from "@/lib/templates/definition";
import { attrLabel, badgeLabels, isFormat } from "@/lib/templates/values";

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

/**
 * 卡片上的两行字：第一行是角标上的字段（游戏的平台、唱片的介质），第二行是副标题（游戏的地区、书的出版社和年份）。
 * 自己录的版本这些都不填，只记了形态，第一行就写实体还是数字；连形态也没有的（从文件导入、没带说明的唱片版本就是这样）写“版本”。
 */
function linesOf(
  template: TemplateDef | undefined,
  edition: EditionLookup,
): [string, string] {
  if (!template) return ["版本", ""];
  const attributes = edition.editionAttributes;
  const shape = isFormat(attributes[FORMAT_KEY]) ? FORMAT_LABELS[attributes[FORMAT_KEY]] : "";
  return [
    badgeLabels(template, attributes).join("、") || shape || "版本",
    template.subtitle
      .map((key) => attrLabel(template, "edition", attributes, key))
      .filter(Boolean)
      .join(" · "),
  ];
}

const chipClass =
  "h-9 rounded-full border px-4 text-sm transition-[background-color,border-color,color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10";
const chipOn = "border-primary bg-primary text-primary-foreground";
const chipOff =
  "border-input text-muted-foreground hover:border-foreground/25 hover:text-foreground";

const tileClass =
  "group flex min-w-0 flex-col gap-2 rounded-2xl p-2 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * 录入时的“你手里的是哪一个？”：一个作品的全部版本，一张卡片一个，点一下就选中。
 * 目录里的版本在前，自己填的在后，各带一行小标题，一眼分得开哪些是标准资料。
 * 版本多的时候上面有一排筛选标签。给出 onNew 时最后一张是“没有我这一版，自己填”。
 */
export function VersionPicker({ workId, template, editions: given, onPick, onNew }: VersionPickerProps) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>(
    given ? { status: "ready", editions: given } : { status: "loading" },
  );
  const [filter, setFilter] = useState<string | null>(null);

  // 自己填：把现在列着的版本都带上，它们都能照着填。还没读出来时只能是空的
  const startOwn = () => onNew?.(state.status === "ready" ? state.editions : []);

  // 页面没给列表时自己去取。页面被藏起来再回来时这个会再跑一遍：读回来之前先显示原来的卡片，不闪骨架屏。
  // 换了作品时整个组件会被重新挂载（见调用处的 key），所以这里不用管“换了作品”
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

  const editions = state.status === "ready" ? state.editions : [];
  // 筛选标签：版本多、又有能筛的字段（游戏的平台、唱片的介质）时才出
  const field = template ? filterField(template) : undefined;
  const choices =
    field && editions.length > FILTER_FROM ? filterChoices(field, editions) : [];
  // 选中的标签在重新取数后没有了，就回到“全部”
  const current = filter && choices.some((choice) => choice.value === filter) ? filter : null;
  const shown = field ? editions.filter((edition) => matchesFilter(field, edition, current)) : editions;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm leading-relaxed font-medium">你手里的是哪一个？</p>
        {state.status === "ready" && (
          <p className="shrink-0 text-xs text-muted-foreground">{editions.length} 个版本</p>
        )}
      </div>

      {choices.length > 1 && (
        <div role="radiogroup" aria-label="筛选版本" className="flex flex-wrap gap-2">
          {[{ value: null, label: "全部" }, ...choices].map((choice) => (
            <button
              key={choice.label}
              type="button"
              role="radio"
              aria-checked={current === choice.value}
              onClick={() => setFilter(choice.value)}
              className={cn(chipClass, current === choice.value ? chipOn : chipOff)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}

      {state.status === "loading" && (
        <div aria-label="版本" role="status" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="aspect-[3/4] rounded-2xl" />
          ))}
          <span className="sr-only">正在读版本</span>
        </div>
      )}

      {state.status === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          版本没有读出来。
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((count) => count + 1);
            }}
          >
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
          {shown.map((edition, index) => {
            const [first, second] = linesOf(template, edition);
            const name = second ? `${first} · ${second}` : first;
            // 换了来源就出一行小标题（目录里的排在自己填的前面，见 queries.ts 的 lookupWorkEditions）
            const headed = index === 0 || shown[index - 1].source !== edition.source;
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
                  onPick={onPick}
                />
              </Fragment>
            );
          })}
          {onNew && (
            <button
              type="button"
              onClick={startOwn}
              className={cn(
                tileClass,
                "items-center justify-center border border-dashed border-border p-6 text-center text-sm text-muted-foreground",
                "hover:border-foreground/25 hover:bg-foreground/[0.03] hover:text-foreground",
              )}
            >
              <PlusIcon className="size-6" />
              没有我这一版，自己填
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 一个版本的一张卡片：封面（没有封面时是一块底色），右上角写着已经有几件，下面两行字（见 linesOf）。 */
function EditionTile({
  edition,
  name,
  first,
  second,
  onPick,
}: {
  edition: EditionLookup;
  // 读屏软件念的名字：两行字合成一句
  name: string;
  first: string;
  second: string;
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
        <span className="relative flex aspect-[3/4] w-full items-end justify-center overflow-hidden rounded-2xl bg-foreground/[0.045] p-2.5 transition-colors group-hover:bg-foreground/[0.07]">
          {edition.coverMediaId && (
            <img
              src={mediaUrl(edition.coverMediaId, "thumb")}
              alt=""
              loading="lazy"
              className="size-full object-contain object-bottom"
            />
          )}
          {edition.itemCount > 0 && (
            <span className="absolute top-1.5 right-1.5 rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground backdrop-blur-md">
              已有 {edition.itemCount} 件
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{first}</span>
          {second && (
            <span className="truncate text-xs text-muted-foreground">{second}</span>
          )}
        </span>
      </button>
  );
}
