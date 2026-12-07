"use client";

import { useEffect, useId, useRef, useState } from "react";
import { onDouban, parseDoubanLink } from "@/lib/catalog/douban/link";
import { titleMatches } from "@/lib/works/same-thing";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { useLinkImport } from "./use-link-import";
import { SuggestionList } from "./suggest-list";
import { useWorkLookup } from "./use-work-lookup";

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
  onPickEdition: (edition: EditionLookup) => void;
  onPickWork: (work: WorkLookup) => void;
  // 点“新建《关键词》”时调用。不给就只是把联想列表收起来
  onCreateNew?: (keyword: string) => void;
  // 贴的豆瓣链接收录好了之后调用，fresh 说的是这次才收进目录的（false 是原来就有）。
  // 不给就按普通的联想处理：当成选了这个版本（onPickEdition）
  onImported?: (edition: EditionLookup, fresh: boolean) => void;
}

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
 * 再新建一个就录重了，而作品用户看不见、没法收拾（见 src/lib/works/same-thing.ts）。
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
  const keyword = value.trim();
  // 是豆瓣的地址（认不认得出条目都算）：这时不去找作品，列表换成“从豆瓣收录”
  const link = parseDoubanLink(value);
  const isLink = link.ok || link.reason === "unsupported";
  const lookupEnabled = !locked && keyword !== "" && template?.hasEdition !== false && !isLink;
  // 一边输入一边找已经录过的作品。只在一个模板里找时带上它：共用这个模板的类别，搜到的是同一批作品
  const { works, loading } = useWorkLookup(keyword, {
    template: template?.id,
    enabled: lookupEnabled,
  });

  const {
    state: linkState,
    start: startImport,
    pressEnter,
  } = useLinkImport({ value, ok: link.ok, onImported, onPickEdition });

  useEffect(() => {
    if (!autoFocusOnDesktop || !window.matchMedia("(pointer: fine)").matches) return;
    inputRef.current?.focus();
  }, [autoFocusOnDesktop]);

  const showList = focused && (lookupEnabled || isLink);
  const nothingFound = !loading && works.length === 0;
  // 结果里有没有同名的（只差写法的算同名）。结果还没回来时当作没有：那一行先是“新建”，结果回来后再变
  const sameName = works.find((work) => titleMatches(work.templateId, keyword, work.title));
  const hasEditions = template?.hasEdition !== false;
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
        <SuggestionList
          template={template}
          keyword={keyword}
          link={link}
          isLink={isLink}
          linkState={linkState}
          onStartImport={() => void startImport()}
          works={works}
          loading={loading}
          nothingFound={nothingFound}
          sameName={sameName}
          hasEditions={hasEditions}
          inputRef={inputRef}
          onPickEdition={onPickEdition}
          onPickWork={onPickWork}
          onCreateNew={onCreateNew}
          collapse={() => setFocused(false)}
        />
      )}
    </div>
  );
}
