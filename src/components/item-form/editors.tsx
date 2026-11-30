"use client";

import { useEffect, useId, useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { RELATION_TYPES, type RelationType } from "@/lib/templates/registry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "./fields";
import type { CustomRow, RelationDraft } from "./form-state";

// ---------- 关联作品 ----------

interface RelationEditorProps {
  relations: RelationDraft[];
  onChange: (next: RelationDraft[]) => void;
  // 不能关联到自己
  excludeWorkId?: string;
}

/** 这个作品和别的作品之间的关系，比如重制自、续作。 */
export function RelationEditor({
  relations,
  onChange,
  excludeWorkId,
}: RelationEditorProps) {
  const updateAt = (index: number, change: Partial<RelationDraft>) =>
    onChange(
      relations.map((relation, i) => (i === index ? { ...relation, ...change } : relation)),
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm leading-none font-medium">关联作品</p>
        <p className="text-xs text-muted-foreground">
          比如这一部是重制版，或者有前作、续作。可以不填。
        </p>
      </div>

      {relations.map((relation, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label="关系"
            className="w-44 shrink-0"
            value={relation.type}
            onChange={(event) => updateAt(index, { type: event.target.value as RelationType })}
          >
            {RELATION_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.formLabel}
              </option>
            ))}
          </NativeSelect>
          <div className="min-w-40 flex-1">
            <WorkPicker
              workId={relation.toWorkId}
              title={relation.toWorkTitle}
              excludeWorkId={excludeWorkId}
              onChange={(workId, title) => updateAt(index, { toWorkId: workId, toWorkTitle: title })}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="删除这条关联"
            onClick={() => onChange(relations.filter((_, i) => i !== index))}
          >
            <XIcon />
          </Button>
        </div>
      ))}

      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange([...relations, { type: "related", toWorkId: "", toWorkTitle: "" }])
          }
        >
          <PlusIcon /> 添加关联
        </Button>
      </div>
    </div>
  );
}

interface WorkSuggestion {
  workId: string;
  title: string;
  // 别名（中文名、简称），显示在标题下面
  aliases: string[];
}

/** 输入标题来找作品，选中后显示成一块可以更换的标签。 */
function WorkPicker({
  workId,
  title,
  excludeWorkId,
  onChange,
}: {
  workId: string;
  title: string;
  excludeWorkId?: string;
  onChange: (workId: string, title: string) => void;
}) {
  const [keyword, setKeyword] = useState("");
  const [focused, setFocused] = useState(false);
  // 查到的结果记着是按哪个关键词查的。关键词变了，旧的结果就不再显示。
  const [result, setResult] = useState<{ keyword: string; works: WorkSuggestion[] } | null>(
    null,
  );
  const inputId = useId();
  const text = keyword.trim();

  // 停下来 250 毫秒没有再输入才去查
  useEffect(() => {
    if (text === "") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ kind: "works", q: text.slice(0, 100) });
      if (excludeWorkId) params.set("exclude", excludeWorkId);
      const response = await fetch(`/api/lookup?${params}`);
      if (cancelled || !response.ok) return;
      const data = (await response.json()) as { works?: WorkSuggestion[] };
      setResult({ keyword: text, works: data.works ?? [] });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text, excludeWorkId]);

  const matches: WorkSuggestion[] = result?.keyword === text ? result.works : [];

  if (workId) {
    return (
      <span className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-foreground/[0.06] px-3 text-sm">
        <span className="truncate">《{title}》</span>
        <button
          type="button"
          aria-label="更换关联的作品"
          className="rounded-full p-0.5 hover:bg-background"
          onClick={() => onChange("", "")}
        >
          <XIcon className="size-3" />
        </button>
      </span>
    );
  }

  return (
    <div className="relative">
      <Input
        id={inputId}
        value={keyword}
        placeholder="输入作品标题来查找"
        autoComplete="off"
        onChange={(event) => setKeyword(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {focused && keyword.trim() !== "" && (
        // 用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了
        <ul
          role="listbox"
          aria-label="匹配的作品"
          className="absolute top-full z-20 mt-2 max-h-60 w-full overflow-y-auto rounded-2xl bg-popover p-1.5 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)] ring-1 ring-border"
        >
          {matches.length === 0 && (
            <li className="px-2 py-2 text-muted-foreground">没有找到这个作品</li>
          )}
          {matches.map((work) => (
            <li key={work.workId} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(work.workId, work.title);
                  setKeyword("");
                }}
                className="w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
              >
                {work.title}
                {work.aliases.length > 0 && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {work.aliases.join(" / ")}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- 自定义的“名称 – 值” ----------

interface CustomAttributesEditorProps {
  rows: CustomRow[];
  onChange: (next: CustomRow[]) => void;
  // 错误信息的键是 item.custom.序号.name 这样的形式
  errors?: Record<string, string>;
  // 上面的一行小标题。不给就没有：外面已经有标题时用
  heading?: string;
}

/**
 * 自己补充的“名称 – 值”。自由添加的藏品主要靠它记信息，
 * 标品也能加，用来记模板里没有的东西。
 */
export function CustomAttributesEditor({
  rows,
  onChange,
  errors,
  heading,
}: CustomAttributesEditorProps) {
  const update = (index: number, change: Partial<CustomRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        {heading && <p className="text-sm leading-none font-medium">{heading}</p>}
        <p className="text-xs text-muted-foreground">
          随便写，比如“导演：诺兰”“材质：银”。
        </p>
      </div>

      {rows.map((row, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="flex flex-1 flex-col gap-1">
            <Input
              aria-label={`第 ${index + 1} 条的名称`}
              placeholder="名称"
              value={row.name}
              onChange={(event) => update(index, { name: event.target.value })}
            />
            {errors?.[`item.custom.${index}.name`] && (
              <p className="text-xs text-destructive">{errors[`item.custom.${index}.name`]}</p>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <Input
              aria-label={`第 ${index + 1} 条的内容`}
              placeholder="内容"
              value={row.value}
              onChange={(event) => update(index, { value: event.target.value })}
            />
            {errors?.[`item.custom.${index}.value`] && (
              <p className="text-xs text-destructive">{errors[`item.custom.${index}.value`]}</p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`删除第 ${index + 1} 条`}
            className="mt-0.5"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <XIcon />
          </Button>
        </div>
      ))}

      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...rows, { name: "", value: "" }])}
        >
          <PlusIcon /> 添加一条
        </Button>
      </div>
    </div>
  );
}
