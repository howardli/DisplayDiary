"use client";

// 标题输入框下面的联想列表（见 title-picker.tsx）：“从豆瓣收录”那一行、正在找、找到的作品、去豆瓣找、新建。
// 哪几块该出在 suggest-model.ts 里算；这里是样子。
import { useEffect, useState, type RefObject } from "react";
import { ExternalLinkIcon, Link2Icon, Loader2Icon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { doubanSearchUrl, onDouban, type DoubanLinkParse } from "@/lib/catalog/douban/link";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { popupListClass } from "@/components/item-form/form-bits";
import { LinkImportRow } from "./link-import-row";
import { WAIT_LONG, suggestPartsOf } from "./suggest-model";
import { WorkRow, newRowClass } from "./suggest-rows";
import type { LinkProgress } from "./use-link-import";

// 结果再多也只占这么高，里面自己滚；底下不留 padding，贴在底边的那一栏下面不会露出别的行
const listClass = cn(popupListClass, "w-full max-h-80 overflow-y-auto pb-0 sm:max-h-96");

/**
 * 这一回等结果算不算久。挂上来开始计时，超过 WAIT_LONG 才是 true；
 * 每换一个关键词重新挂一个（用的地方带着 key），结果一到就卸掉
 */
function useWaitingLong(): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), WAIT_LONG);
    return () => clearTimeout(timer);
  }, []);
  return slow;
}

const loadingItem = (
  <li className="flex items-center gap-2 px-2 py-2 text-muted-foreground">
    <Loader2Icon className="size-4 animate-spin" />
    正在找…
  </li>
);

/** 列表里别的行已经有了：“正在找…”等得久才加在最上面 */
function LoadingRow() {
  return useWaitingLong() ? loadingItem : null;
}

/** 别的什么都没有、只是在等：等得久才弹出整个列表，免得一打字就先闪出一个空盒子 */
function LoadingList() {
  return useWaitingLong() ? (
    <ul role="listbox" aria-label="已经录过的" className={listClass}>
      {loadingItem}
    </ul>
  ) : null;
}

/** 目录里没找到想要的条目时指的一条路：去豆瓣找（新标签页），找到后把条目页的地址贴回来就能收录（见 LinkImportRow）。 */
function DoubanSearchRow({
  keyword,
  templateId,
  inputRef,
}: {
  keyword: string;
  templateId: string | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    // 目录里没有想要的条目（哪怕带出了别的相似结果）时指一条路：去豆瓣找到条目页，把地址贴回来就能收进来（见上面的“从豆瓣收录”）。
    // 豆瓣在新标签页里打开，这一页不动；点下去的同时把关键词选中，贴回来的链接就替掉了它。
    // 这一行不是可以选的项，所以不给 option 的角色
    <li>
      <a
        href={doubanSearchUrl(keyword, templateId)}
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
  );
}

/** 贴在列表最底下的操作区：书、唱片或跨类别搜索时带“去豆瓣找”，底下是“新建《关键词》”（已有同名时变成加版本 + “不是它？新建”）。 */
function FooterRows({
  keyword,
  templateId,
  showDouban,
  results,
  sameName,
  nothingFound,
  inputRef,
  onPickWork,
  onCreateNew,
  collapse,
}: {
  keyword: string;
  templateId: string | undefined;
  showDouban: boolean;
  // 上面有没有列出来的作品：有才和它们隔一道线
  results: boolean;
  // 结果里同名的那个作品（只差写法的算同名）
  sameName: WorkLookup | undefined;
  nothingFound: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onPickWork: (work: WorkLookup) => void;
  // 点“新建《关键词》”时调用。不给就只是把联想列表收起来
  onCreateNew?: (keyword: string) => void;
  collapse: () => void;
}) {
  // 跨类别找的时候，新建要换个地方填；在表单里把字段展开自己填（见 form-transitions.ts 的 newStarted），没有这一步时只要把列表收起来
  // 点了就把列表收起来：名字已经填进去了，接下来的事在表单上
  const createNew = () => {
    if (onCreateNew) onCreateNew(keyword);
    collapse();
  };
  return (
    // 一起贴在列表的底边上：结果再多（哪怕带出了不相关的条目），不用滚动也能去豆瓣找或新建。
    // 包在同一层里贴住，上面的行不会被下面盖住；被盖住的是结果的最后几行，往上滚就看得见。
    // 外层两层只是排版，读屏软件只听得到里面的项
    <li
      role="none"
      className={cn("sticky bottom-0 bg-popover", results && "border-t border-border")}
    >
      <ul role="none">
        {showDouban && (
          <DoubanSearchRow keyword={keyword} templateId={templateId} inputRef={inputRef} />
        )}
        {sameName && (
          // 名字一样、其实是另一样东西的（同名的书、别的机器上的游戏）也从这儿新建，不被“加一个自己的版本”那一行挡住。
          // 这一行不是可以选的项，所以不给 option 的角色
          <li className={cn(showDouban && "border-t border-border")}>
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                createNew();
              }}
              className={cn(newRowClass, "text-xs text-muted-foreground")}
            >
              <PlusIcon className="size-4 shrink-0" />
              不是它？新建《{keyword}》
            </button>
          </li>
        )}
        <li
          role="option"
          aria-selected={false}
          className={cn(showDouban && !sameName && "border-t border-border")}
        >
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
                createNew();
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
      </ul>
    </li>
  );
}

/** 联想列表。哪几块该出在 suggest-model.ts 里算；等新结果时留着上一次的结果，是 TitlePicker 交进来的（见 title-picker.tsx）。 */
export function SuggestionList({
  template,
  keyword,
  link,
  isLink,
  linkState,
  onStartImport,
  works,
  loading,
  nothingFound,
  sameName,
  hasEditions,
  answered,
  inputRef,
  onPickEdition,
  onPickWork,
  onCreateNew,
  collapse,
}: {
  // 在哪个模板的作品里找。不给就在所有模板里找，每行后面标明是哪一类
  template?: TemplateDef;
  keyword: string;
  // 输入的内容读出来的豆瓣链接，认不认得出条目都算
  link: DoubanLinkParse;
  // 是不是一个豆瓣的地址：这时不去找作品，列表里只有“从豆瓣收录”
  isLink: boolean;
  linkState: LinkProgress;
  onStartImport: () => void;
  works: WorkLookup[];
  loading: boolean;
  nothingFound: boolean;
  sameName: WorkLookup | undefined;
  hasEditions: boolean;
  // 这一回输入以来查完过没有。第一次还没查完时先不出“新建”那一行（见 suggest-model.ts）
  answered: boolean;
  // 去豆瓣找的那一行点下去时，把输入框里的关键词选中
  inputRef: RefObject<HTMLInputElement | null>;
  onPickEdition: (edition: EditionLookup) => void;
  onPickWork: (work: WorkLookup) => void;
  onCreateNew?: (keyword: string) => void;
  collapse: () => void;
}) {
  const parts = suggestPartsOf({
    link: link.ok ? "ok" : isLink ? "unsupported" : null,
    loading,
    rows: works.length,
    template,
    hasEditions,
    answered,
  });
  const showDouban = !template || onDouban(template.id);
  // 一块都没有：要么只是在等结果（等得久才弹出一行“正在找…”），要么真的没有（见 suggest-model.ts）
  if (!parts.shown) return loading && !isLink ? <LoadingList key={keyword} /> : null;
  // 等新结果时留着的是上一次的结果（见 title-picker.tsx）：淡淡地显示；有没有同名的要等新结果才知道
  const stale = loading && works.length > 0;

  return (
    // 列表里的按钮用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了。
    // 底下不留 padding：底栏（去豆瓣找、新建）贴着列表底边，下面不会露出别的行
    <ul role="listbox" aria-label="已经录过的" className={listClass}>
      {link.ok && (
        <LinkImportRow link={link.link} state={linkState} onStart={onStartImport} />
      )}

      {link.ok ? null : link.reason === "unsupported" ? (
        <li className="px-2 py-2 leading-relaxed text-muted-foreground">
          豆瓣的地址只认书和唱片的条目页。
        </li>
      ) : null}

      {!isLink && loading && <LoadingRow key={keyword} />}
      {!isLink &&
        works.map((work) => (
          <WorkRow
            key={work.workId}
            work={work}
            kind={template ? null : work.templateName}
            dimmed={stale}
            onPickEdition={onPickEdition}
            onPickWork={onPickWork}
          />
        ))}

      {!isLink && parts.footer && (
        <FooterRows
          keyword={keyword}
          templateId={template?.id}
          showDouban={showDouban}
          results={works.length > 0}
          sameName={stale ? undefined : sameName}
          nothingFound={nothingFound}
          inputRef={inputRef}
          onPickWork={onPickWork}
          onCreateNew={onCreateNew}
          collapse={collapse}
        />
      )}
    </ul>
  );
}
