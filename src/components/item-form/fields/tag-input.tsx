"use client";

import { useId, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { popupListClass } from "@/components/item-form/form-bits";
import { TAG_NAME_MAX } from "@/lib/tags/normalize";
import { addTags, hasTag, matchingTags } from "./chip-model";

interface TagInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  // 这个空间里正在用的标签，输入时用来补全
  used: string[];
  // 常用的几个，点一下就加上
  suggestions: string[];
  error?: string;
}

/**
 * 打标签：回车或者逗号分隔，输入时补全已经用过的，下面有常用的可以直接点。
 */
export function TagInput({ value, onChange, used, suggestions, error }: TagInputProps) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  // 正在用输入法拼字时不按逗号切分、失焦时不把未上屏拼音当成标签
  const composing = useRef(false);

  const add = (raw: string) => {
    const next = addTags(value, raw);
    if (next) onChange(next);
  };

  const commitIfComma = (text: string) => {
    if (/[,，]/.test(text)) {
      add(text);
      setDraft("");
    } else {
      setDraft(text);
    }
  };

  const matches = matchingTags(used, value, draft);
  const extra = suggestions.filter((tag) => !hasTag(value, tag));

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>标签</Label>
      <div className="relative">
        <div
          className={cn(
            "flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl px-2 py-1.5 transition-[box-shadow,background-color] focus-within:bg-foreground/[0.07] focus-within:ring-3 focus-within:ring-ring/30",
            field,
          )}
        >
          {value.map((tag) => (
            <span
              key={tag}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-foreground/[0.06] pr-1 pl-3 text-sm pointer-coarse:min-h-8"
            >
              {tag}
              <button
                type="button"
                aria-label={`移除标签 ${tag}`}
                onClick={() => onChange(value.filter((other) => other !== tag))}
                className="rounded-full p-0.5 outline-none transition-colors hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:p-1"
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
          <input
            id={id}
            value={draft}
            maxLength={TAG_NAME_MAX}
            autoComplete="off"
            placeholder={value.length === 0 ? "想怎么标就怎么标，回车分隔" : ""}
            aria-invalid={Boolean(error)}
            className="h-7 min-w-24 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/70 md:text-sm"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              commitIfComma(event.currentTarget.value);
            }}
            onChange={(event) => {
              if (composing.current) setDraft(event.target.value);
              else commitIfComma(event.target.value);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              if (composing.current) return;
              // 输到一半就点走了，也把它当成一个标签
              add(draft);
              setDraft("");
            }}
            onKeyDown={(event) => {
              if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" || event.key === "," || event.key === "，") {
                // 回车只是加一个标签，不提交表单
                event.preventDefault();
                add(draft);
                setDraft("");
              } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
                onChange(value.slice(0, -1));
              }
            }}
          />
        </div>

        {focused && matches.length > 0 && (
          // 列表里的按钮用 onMouseDown 响应，这样在输入框失焦之前就已经处理完了
          <ul
            role="listbox"
            aria-label="匹配的标签"
            className={cn(popupListClass, "w-full overflow-hidden")}
          >
            {matches.map((tag) => (
              <li key={tag} role="option" aria-selected={false}>
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    add(tag);
                    setDraft("");
                  }}
                  className="w-full rounded-lg px-2.5 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted pointer-coarse:py-2.5"
                >
                  {tag}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {extra.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">常用</span>
          {extra.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-label={`添加标签 ${tag}`}
              onClick={() => add(tag)}
              className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-8 pointer-coarse:py-1.5"
            >
              {tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
