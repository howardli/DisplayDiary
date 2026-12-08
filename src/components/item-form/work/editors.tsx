"use client";

import { useId, useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { workNames } from "@/lib/works/names";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { popupListClass } from "@/components/item-form/form-bits";
import type { RelationDraft } from "@/components/item-form/form-state";
import { useWorkLookup } from "@/components/item-form/title/use-work-lookup";
import { RELATION_TYPES, type RelationType } from "@/lib/templates/built-in";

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
        <p className="text-sm leading-none font-medium">关联</p>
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
  const inputId = useId();
  const text = keyword.trim();
  // 一边输入一边找已经录过的作品，不列自己
  const { works: matches } = useWorkLookup(text, { exclude: excludeWorkId, enabled: text !== "" });

  if (workId) {
    return (
      <span className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-foreground/[0.06] px-3 text-sm">
        <span className="truncate">《{title}》</span>
        <button
          type="button"
          aria-label="更换关联"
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
        placeholder="输入名字、作者来查找"
        autoComplete="off"
        onChange={(event) => setKeyword(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {focused && keyword.trim() !== "" && (
        // 用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了
        <ul
          role="listbox"
          aria-label="匹配的"
          className={cn(popupListClass, "w-full max-h-60 overflow-y-auto")}
        >
          {matches.length === 0 && (
            <li className="px-2 py-2 text-muted-foreground">没有找到</li>
          )}
          {matches.map((work) => {
            const names = workNames(work);
            return (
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
                  {/* 名字对不上、是按作者、开发商这些找到的：说一声是哪一项 */}
                  {work.matchedBasic && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {work.matchedBasic}
                    </span>
                  )}
                  {names.length > 0 && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {names.join(" / ")}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
