"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronRightIcon,
  ExternalLinkIcon,
  Link2Icon,
  Loader2Icon,
  PlusIcon,
} from "lucide-react";
import {
  doubanSearchUrl,
  onDouban,
  parseDoubanLink,
  type DoubanKind,
} from "@/lib/catalog/douban-link";
import type { TemplateDef } from "@/lib/templates/registry";
import { workNames } from "@/lib/catalog/names";
import { titleMatches } from "@/lib/items/same-thing";
import { mediaUrl } from "@/lib/media/url";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CatalogImport, EditionSuggestion, WorkSuggestion } from "./suggestions";

interface TitlePickerProps {
  // 在哪个模板的作品里找。不给就在所有模板里找，每行后面标明是哪一类
  template?: TemplateDef;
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
  // 贴的豆瓣链接收录好了之后调用，fresh 说的是这次才收进目录的（false 是原来就有）。
  // 不给就按普通的联想处理：当成选了这个版本（onPickEdition）
  onImported?: (edition: EditionSuggestion, fresh: boolean) => void;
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

const rowClass =
  "flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted";
// 贴在列表最底下那一行（新建，或者给已有的加一个自己的版本）
const newRowClass =
  "flex w-full items-center gap-2 rounded-md border-t border-border px-2 py-2 text-left outline-none hover:bg-muted focus-visible:bg-muted";

async function lookupWorks(query: { q: string; template?: string }): Promise<WorkSuggestion[]> {
  const params = new URLSearchParams({ kind: "works", ...query });
  const response = await fetch(`/api/lookup?${params}`);
  if (!response.ok) return [];
  const data = (await response.json()) as { works?: WorkSuggestion[] };
  return data.works ?? [];
}

/** 请服务器去豆瓣把这条收录进目录。服务器没答上来、网络断了，都换成一句说明。 */
async function importFromDouban(url: string): Promise<CatalogImport> {
  let response: Response;
  try {
    response = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch {
    return { status: "error", message: "没有连上服务器，稍后再试。" };
  }
  if (response.status === 401) {
    return { status: "error", message: "登录状态已过期，请重新登录之后再贴一次。" };
  }
  const data = (await response.json().catch(() => null)) as CatalogImport | null;
  return data ?? { status: "error", message: "服务器没有答上来，稍后再试。" };
}

/** 贴的豆瓣链接收到哪一步了。 */
type LinkProgress =
  | { phase: "idle" }
  | { phase: "loading" }
  // retry：再试一次有意义（网络、服务器的问题）。豆瓣上没有、被拦了就不必了
  | { phase: "failed"; message: string; retry: boolean };

const IDLE: LinkProgress = { phase: "idle" };
const KIND_NOUN: Record<DoubanKind, string> = { book: "这本书", music: "这张唱片" };

/**
 * 标题输入框。一边输入一边列出已经录过的版本，同一样东西占一行：
 * 只有一个版本的，点一下就选用它；有好几个版本的，进表单再选是哪一个。
 * 有作品就有版本，没有带版本信息的作品下面是一个默认版本，所以每一行都落在这两种里。
 *
 * 输入的要是豆瓣的书或唱片的条目链接，列表就换成一行“从豆瓣收录”：
 * 点一下（或者回车）请服务器去把它收进公共目录，收好了就直接选它，不用再点一次。
 * 搜不到的时候有一行带你去豆瓣找（新标签页），找到后把条目页的地址贴回来就走上面这条路。
 *
 * 贴在列表最底下的那一行是“新建《关键词》”。已经有同名的了，它就变成“给《关键词》加一个自己的版本”：
 * 再新建一个就录重了，而作品用户看不见、没法收拾（见 src/lib/items/same-thing.ts）。
 */
export function TitlePicker({
  template,
  value,
  error,
  locked = false,
  autoFocusOnDesktop = false,
  onChange,
  onPickEdition,
  onPickWork,
  onCreateNew,
  onImported,
}: TitlePickerProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  // 查到的结果记着是按哪个关键词查的。关键词变了，旧的结果就不再显示。
  const [result, setResult] = useState<{ keyword: string; works: WorkSuggestion[] } | null>(
    null,
  );
  const keyword = value.trim();
  // 是豆瓣的地址（认不认得出条目都算）：这时不去找作品，列表换成“从豆瓣收录”
  const link = parseDoubanLink(value);
  const isLink = link.ok || link.reason === "unsupported";
  const lookupEnabled = !locked && keyword !== "" && template?.hasEdition !== false && !isLink;
  const works: WorkSuggestion[] = result?.keyword === keyword ? result.works : [];
  // 还在等这个关键词的结果
  const loading = lookupEnabled && result?.keyword !== keyword;

  // 收录到哪一步了，记着是针对当时那个链接的。输入变了，旧的状态就不再显示
  const [progress, setProgress] = useState<{ url: string; state: LinkProgress } | null>(null);
  const linkState: LinkProgress =
    link.ok && progress?.url === value ? progress.state : IDLE;

  useEffect(() => {
    if (!autoFocusOnDesktop || !window.matchMedia("(pointer: fine)").matches) return;
    inputRef.current?.focus();
  }, [autoFocusOnDesktop]);

  // 停下来 250 毫秒没有再输入才去查，免得每敲一个字都发一次请求
  useEffect(() => {
    if (!lookupEnabled) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      // 只在一个模板里找时带上它：共用这个模板的类别，搜到的是同一批作品
      const query = { q: keyword.slice(0, 100), ...(template ? { template: template.id } : {}) };
      const found = await lookupWorks(query);
      if (cancelled) return;
      setResult({ keyword, works: found });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [keyword, template, lookupEnabled]);

  const showList = focused && (lookupEnabled || isLink);
  const nothingFound = !loading && works.length === 0;
  // 结果里有没有同名的（只差写法的算同名）。结果还没回来时当作没有：那一行先是“新建”，结果回来后再变
  const sameName = works.find((work) => titleMatches(work.templateId, keyword, work.title));
  // 跨着所有模板找的时候，每行后面标明是哪一类。只在一个模板里找时不用标
  const kindOf = (work: WorkSuggestion) => (template ? null : work.templateName);
  const hasEditions = template?.hasEdition !== false;

  // ---------- 贴豆瓣链接 ----------

  const startImport = async () => {
    if (!link.ok) return;
    const url = value;
    setProgress({ url, state: { phase: "loading" } });
    const answer = await importFromDouban(url);
    if (answer.status === "imported" || answer.status === "existing") {
      // 收好了就选它。添加页给了 onImported 的，由它带着版本进表单
      const fresh = answer.status === "imported";
      if (onImported) onImported(answer.edition, fresh);
      else onPickEdition(answer.edition);
      return;
    }
    setProgress({
      url,
      state: {
        phase: "failed",
        message:
          answer.status === "not_found" ? "豆瓣上没有这个条目了，可能已经被删掉。" : answer.message,
        retry: answer.status === "error",
      },
    });
  };

  // 回车：没开始就开始收录，失败了还能再试的就再试一次。正在收录时回车不做别的
  const pressEnter = () => {
    if (linkState.phase === "idle" || (linkState.phase === "failed" && linkState.retry)) {
      void startImport();
    }
  };

  const linkRow = (() => {
    if (!link.ok) return null;
    if (linkState.phase === "failed") {
      return (
        <li className="flex flex-col gap-1 px-2 py-2 leading-relaxed text-muted-foreground">
          <span>{linkState.message}</span>
          {linkState.retry && (
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                void startImport();
              }}
              className="self-start rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              再试一次
            </button>
          )}
        </li>
      );
    }
    const busy = linkState.phase === "loading";
    return (
      <li role="option" aria-selected={false}>
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onMouseDown={(event) => {
            event.preventDefault();
            if (!busy) void startImport();
          }}
          className={rowClass}
        >
          {/* 和别处的小封面同样大的一块：收录好了它就变成封面 */}
          <span className="flex h-11 w-8 shrink-0 items-center justify-center rounded bg-foreground/[0.05] text-muted-foreground">
            {busy ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <Link2Icon className="size-4" />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium">
              {busy ? "正在从豆瓣收录…" : `从豆瓣收录${KIND_NOUN[link.link.kind]}`}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {busy ? "要去一趟豆瓣，大约等几秒" : "收进目录，以后搜得到"}
            </span>
          </span>
        </button>
      </li>
    );
  })();

  return (
    <div className="relative flex flex-col gap-2">
      <Label htmlFor={id} data-required="true">
        {hasEditions ? (template ? "标题" : "搜索") : "名称"}
      </Label>
      <Input
        ref={inputRef}
        id={id}
        value={value}
        placeholder={
          hasEditions
            ? template
              ? onDouban(template.id)
                ? "它的名字，也能贴豆瓣的条目链接"
                : "名字，比如一款游戏、一张专辑"
              : "搜书、唱片、游戏，也能贴豆瓣链接…"
            : "给它起个名字，也能贴豆瓣的条目链接"
        }
        autoComplete="off"
        required
        readOnly={locked}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          // 是链接时回车不去提交表单（那会把链接当成标题存下来），而是开始收录。正在收录时不做别的
          if (event.key !== "Enter" || !link.ok || linkState.phase === "loading") return;
          event.preventDefault();
          pressEnter();
        }}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}

      {showList && (
        // 列表里的按钮用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了
        <ul
          role="listbox"
          aria-label="已经录过的"
          className="absolute top-full z-20 mt-2 max-h-80 w-full overflow-y-auto rounded-2xl bg-popover p-1.5 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)] ring-1 ring-border"
        >
          {link.ok && linkRow}

          {link.ok ? null : link.reason === "unsupported" ? (
            <li className="px-2 py-2 leading-relaxed text-muted-foreground">
              豆瓣的地址只认书和唱片的条目页。
            </li>
          ) : null}

          {!isLink && loading && (
            <li className="flex items-center gap-2 px-2 py-2 text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              正在找…
            </li>
          )}

          {!isLink &&
            !loading &&
            works.map((work) => {
              const kind = kindOf(work);
              const edition = work.onlyEdition;

              if (edition) {
                // 只有一个版本：这一行就是它，点一下直接选用
                return (
                  <li key={work.workId} role="option" aria-selected={false}>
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
                  {/* 标题是外文原名，靠中文名和别名认出来是哪个作品，所以放在第二行的开头。
                      自己录的东西不在目录里，第二行也写明 */}
                  <span className="truncate text-xs text-muted-foreground">
                    {workNames(work).length > 0 && `${workNames(work).join(" / ")} · `}
                    {work.source === "own" && "自己录的 · "}
                    {edition.summary || "已有版本"}
                          {" · "}
                          {edition.itemCount} 个藏品
                        </span>
                      </span>
                      {kind && (
                        <span className="shrink-0 text-xs text-muted-foreground">{kind}</span>
                      )}
                    </button>
                  </li>
                );
              }

              // 有好几个版本：进了表单再挑是哪一个
              return (
                <li key={work.workId} role="option" aria-selected={false}>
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
                        {workNames(work).length > 0 && `${workNames(work).join(" / ")} · `}
                        {work.source === "own" && "自己录的 · "}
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
            })}

          {!isLink && !loading && nothingFound && hasEditions && (template ? onDouban(template.id) : true) && (
            // 搜不到的时候指一条路：目录里没有的，去豆瓣找到它的条目页，把地址贴回来就能收进来（见上面的“从豆瓣收录”）。
            // 豆瓣在新标签页里打开，这一页不动；点下去的同时把关键词选中，贴回来的链接就替掉了它。
            // 这一行不是可以选的项，所以不给 option 的角色
            <li>
              <a
                href={doubanSearchUrl(keyword, template?.id)}
                target="_blank"
                rel="noopener noreferrer"
                onMouseDown={(event) => {
                  event.preventDefault();
                  inputRef.current?.focus();
                  inputRef.current?.select();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left outline-none hover:bg-muted focus-visible:bg-muted"
              >
                <Link2Icon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">目录里没有？去豆瓣找《{keyword}》</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    新开一页打开豆瓣，找到后把条目页的地址贴回这里
                  </span>
                </span>
                <ExternalLinkIcon className="size-4 shrink-0 text-muted-foreground/70" />
              </a>
            </li>
          )}

          {!isLink && !loading && hasEditions && (
            // 贴在列表底下：结果再多，不用滚动也能新建
            <li role="option" aria-selected={false} className="sticky bottom-0 bg-popover">
              {sameName ? (
                // 进了表单当是在它下面新增版本：基本信息用已有的，只填版本自己的
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onPickWork(sameName);
                  }}
                  className={newRowClass}
                >
                  <PlusIcon className="size-4 shrink-0" />
                  给《{keyword}》加一个自己的版本
                </button>
              ) : (
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    // 跨类别找的时候，新建要换个地方填；在表单里只要把列表收起来
                    if (onCreateNew) onCreateNew(keyword);
                    else setFocused(false);
                  }}
                  className={newRowClass}
                >
                  <PlusIcon className="size-4 shrink-0" />
                  新建《{keyword}》
                  {nothingFound && (
                    <span className="text-xs text-muted-foreground">还没有录过</span>
                  )}
                </button>
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
