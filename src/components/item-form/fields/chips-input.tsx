"use client";

// 一串可以随便加、随便删的短文字：模板的常用标签、单选多选的候选项都用它。
import { useState } from "react";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { OPTION_MAX } from "@/lib/templates/fields";
import { field as fieldClass } from "@/components/ui/field";

/** 一串可以随便加、随便删的短文字，回车或逗号添加，退格删最后一项。 */
export function ChipsInput({
  value,
  onChange,
  placeholder,
  max,
  "aria-label": label,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max: number;
  "aria-label": string;
}) {
  const [draft, setDraft] = useState("");

  // 一次贴进来好几个也可以，逗号分隔
  const add = (raw: string) => {
    const parts = raw
      .split(/[,，]/)
      .map((part) => part.trim())
      .filter((part) => part !== "" && part.length <= OPTION_MAX);
    const next = [...value];
    for (const part of parts) {
      if (next.length >= max) break;
      if (!next.includes(part)) next.push(part);
    }
    onChange(next);
  };

  return (
    <div
      className={cn(
        "flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl px-2 py-1.5",
        fieldClass,
      )}
    >
      {value.map((item) => (
        <span
          key={item}
          className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-foreground/[0.06] pr-1 pl-3 text-sm"
        >
          <span className="truncate">{item}</span>
          <button
            type="button"
            aria-label={`去掉“${item}”`}
            className="rounded-full p-0.5 hover:bg-background"
            onClick={() => onChange(value.filter((other) => other !== item))}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <input
        aria-label={label}
        value={draft}
        placeholder={value.length === 0 ? placeholder : undefined}
        autoComplete="off"
        disabled={value.length >= max}
        className="h-7 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/80"
        onChange={(event) => {
          // 输入逗号就当一项的结束
          if (/[,，]/.test(event.target.value)) {
            add(event.target.value);
            setDraft("");
          } else setDraft(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(draft);
            setDraft("");
          } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
      />
    </div>
  );
}
