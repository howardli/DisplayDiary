"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { attrLabel, attrLabels, getTemplate, type CategoryDef } from "@/lib/categories/registry";
import type { Attributes } from "@/lib/categories/validation";
import { mediaUrl } from "@/lib/media/url";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface EditionSuggestion {
  editionId: string;
  workId: string;
  workTitle: string;
  editionAttributes: Attributes;
  workAttributes: Attributes;
  // 作品用的字段模板，比如 book、music
  category: string;
  itemCount: number;
  // 这个空间里最近一件用了这个版本的藏品
  latestItemId: string | null;
  // 版本的封面，版本没有时是作品的封面
  coverMediaId: string | null;
  // 来自公共目录，不归这个空间：只能引用，不能改，也不能换封面
  shared: boolean;
  // 作品来自公共目录
  workShared: boolean;
}

export interface WorkSuggestion {
  workId: string;
  title: string;
  // 作品用的字段模板
  category: string;
  // 作品自己填的信息，比如艺术家、作者
  attributes: Attributes;
  coverMediaId: string | null;
  // 来自公共目录，不归这个空间：只能引用，不能改
  shared: boolean;
}

interface TitlePickerProps {
  // 在哪个类别里找。不给就在所有标品里找，每行标明是书、唱片还是游戏
  category?: CategoryDef;
  value: string;
  error?: string;
  // true 时标题只读：它来自不能改的作品，比如公共目录里的
  locked?: boolean;
  // 一打开就聚焦到输入框，但只在电脑上：手机上一聚焦就弹键盘，会挡住下面的东西
  autoFocusOnDesktop?: boolean;
  onChange: (title: string) => void;
  onPickEdition: (edition: EditionSuggestion) => void;
  onPickWork: (work: WorkSuggestion) => void;
  // 点“新建《关键词》”时调用。不给就只是把联想列表收起来
  onCreateNew?: (keyword: string) => void;
}

/** 版本的简单说明，比如“PS5、Steam · 标准版”。 */
function describe(category: CategoryDef, attributes: Attributes) {
  return [
    ...category.badges.flatMap((key) => attrLabels(category, "edition", attributes, key)),
    ...category.subtitle.map((key) => attrLabel(category, "edition", attributes, key)),
    attributes.format === "digital" ? "数字版" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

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

async function lookup(
  kind: "editions" | "works",
  query: { q: string; category?: string },
): Promise<EditionSuggestion[] | WorkSuggestion[]> {
  const params = new URLSearchParams({ kind, ...query });
  const response = await fetch(`/api/lookup?${params}`);
  if (!response.ok) return [];
  const data = (await response.json()) as Record<
    "editions" | "works",
    EditionSuggestion[] | WorkSuggestion[]
  >;
  return data[kind] ?? [];
}

/**
 * 标题输入框。一边输入一边列出已经录过的版本和作品：
 * 可以直接选用某个版本，也可以在已有作品下新增版本。
 */
export function TitlePicker({
  category,
  value,
  error,
  locked = false,
  autoFocusOnDesktop = false,
  onChange,
  onPickEdition,
  onPickWork,
  onCreateNew,
}: TitlePickerProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  // 查到的结果记着是按哪个关键词查的。关键词变了，旧的结果就不再显示。
  const [result, setResult] = useState<{
    keyword: string;
    editions: EditionSuggestion[];
    works: WorkSuggestion[];
  } | null>(null);
  const keyword = value.trim();
  const lookupEnabled = !locked && keyword !== "" && category?.hasEdition !== false;
  const editions: EditionSuggestion[] = result?.keyword === keyword ? result.editions : [];
  const works: WorkSuggestion[] = result?.keyword === keyword ? result.works : [];
  // 还在等这个关键词的结果
  const loading = lookupEnabled && result?.keyword !== keyword;

  useEffect(() => {
    if (!autoFocusOnDesktop || !window.matchMedia("(pointer: fine)").matches) return;
    inputRef.current?.focus();
  }, [autoFocusOnDesktop]);

  // 停下来 250 毫秒没有再输入才去查，免得每敲一个字都发一次请求
  useEffect(() => {
    if (!lookupEnabled) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      // 只在一个类别里找时带上它；类别编号就是字段模板的名字
      const query = { q: keyword.slice(0, 100), ...(category ? { category: category.id } : {}) };
      const [foundEditions, foundWorks] = await Promise.all([
        lookup("editions", query),
        lookup("works", query),
      ]);
      if (cancelled) return;
      setResult({
        keyword,
        editions: foundEditions as EditionSuggestion[],
        works: foundWorks as WorkSuggestion[],
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [keyword, category, lookupEnabled]);

  const showList = focused && lookupEnabled;
  const nothingFound = !loading && editions.length === 0 && works.length === 0;
  // 跨类别找的时候，每行后面标明是哪一类
  const kindOf = (template: string) => (category ? null : getTemplate(template)?.label);
  const hasEditions = category?.hasEdition !== false;

  return (
    <div className="relative flex flex-col gap-2">
      <Label htmlFor={id} data-required="true">
        {hasEditions ? (category ? "标题" : "搜索") : "名称"}
      </Label>
      <Input
        ref={inputRef}
        id={id}
        value={value}
        placeholder={
          hasEditions
            ? category
              ? "作品的名字，比如一款游戏、一张专辑"
              : "搜一本书、一张专辑、一款游戏…"
            : "给它起个名字"
        }
        autoComplete="off"
        required
        readOnly={locked}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}

      {showList && (
        // 列表里的按钮用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了
        <ul
          role="listbox"
          aria-label="已经录过的版本和作品"
          className="absolute top-full z-20 mt-2 max-h-80 w-full overflow-y-auto rounded-2xl bg-popover p-1.5 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)] ring-1 ring-border"
        >
          {loading && (
            <li className="flex items-center gap-2 px-2 py-2 text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              正在找…
            </li>
          )}

          {!loading &&
            editions.map((edition) => {
              const template = getTemplate(edition.category);
              return (
                <li key={edition.editionId} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      onPickEdition(edition);
                    }}
                    className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted"
                  >
                    <Thumb mediaId={edition.coverMediaId} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">{edition.workTitle}</span>
                      <span className="text-xs text-muted-foreground">
                        {(template && describe(template, edition.editionAttributes)) || "已有版本"}
                        {" · "}
                        {edition.itemCount} 个藏品
                      </span>
                    </span>
                    {kindOf(edition.category) && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {kindOf(edition.category)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}

          {!loading &&
            works.map((work) => (
              <li key={`new-${work.workId}`} role="option" aria-selected={false}>
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onPickWork(work);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted"
                >
                  {work.coverMediaId ? <Thumb mediaId={work.coverMediaId} /> : <PlusIcon className="size-4 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate">在《{work.title}》下新增版本</span>
                  {kindOf(work.category) && (
                    <span className="shrink-0 text-xs">{kindOf(work.category)}</span>
                  )}
                </button>
              </li>
            ))}

          {!loading && hasEditions && (
            // 贴在列表底下：结果再多，不用滚动也能新建
            <li role="option" aria-selected={false} className="sticky bottom-0 bg-popover">
              <button
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  // 跨类别找的时候，新建要换个地方填；在表单里只要把列表收起来
                  if (onCreateNew) onCreateNew(keyword);
                  else setFocused(false);
                }}
                className="flex w-full items-center gap-2 rounded-md border-t border-border px-2 py-2 text-left outline-none hover:bg-muted focus-visible:bg-muted"
              >
                <PlusIcon className="size-4 shrink-0" />
                新建《{keyword}》
                {nothingFound && (
                  <span className="text-xs text-muted-foreground">还没有录过</span>
                )}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
