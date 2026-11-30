"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { isPartialDateInvalid } from "@/lib/partial-date";
import type { FieldDef } from "@/lib/templates/registry";
import { Button } from "@/components/ui/button";
import { field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DATE_ERROR, DateInput } from "./date-input";
import { MultiSelect } from "./multi-select";

// 表单里字段的取值。数字在表单里先按文字保存，提交时由服务器转成数字。
export type FieldValue = string | number | boolean | string[] | undefined;
export type FormValues = Record<string, FieldValue>;

interface FieldProps {
  field: FieldDef;
  value: FieldValue;
  error?: string;
  onChange: (value: FieldValue) => void;
}

// 下拉框里“自己填写”这一项的值。它不会和真正的候选项撞上，因为候选项的值都是小写的英文。
const CUSTOM = "__custom__";

/** 按字段的种类画出对应的输入框。 */
export function FieldInput({ field, value, error, onChange }: FieldProps) {
  const id = useId();
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  // 错误信息：服务器指出来的，或者日期写得读不出来。
  // 日期等不到失焦就可能提交（比如按了回车），所以在这里就指出来
  const message =
    error ?? (field.kind === "date" && isPartialDateInvalid(value) ? DATE_ERROR : undefined);

  let control: ReactNode;
  switch (field.kind) {
    case "text":
      control = (
        <Input
          id={id}
          value={text}
          placeholder={field.placeholder}
          aria-invalid={Boolean(error)}
          onChange={(event) => onChange(event.target.value || undefined)}
        />
      );
      break;
    case "number":
      control = (
        <div className="relative">
          <Input
            id={id}
            inputMode="decimal"
            value={text}
            placeholder={field.placeholder}
            aria-invalid={Boolean(error)}
            className={field.unit ? "pr-10" : undefined}
            onChange={(event) => onChange(event.target.value.trim() || undefined)}
          />
          {field.unit && (
            <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">
              {field.unit}
            </span>
          )}
        </div>
      );
      break;
    case "date":
      control = (
        <DateInput
          id={id}
          label={field.label}
          value={text}
          invalid={Boolean(message)}
          onChange={(next) => onChange(next || undefined)}
        />
      );
      break;
    case "boolean":
      control = (
        <NativeSelect
          id={id}
          value={typeof value === "boolean" ? String(value) : ""}
          aria-invalid={Boolean(error)}
          onChange={(event) =>
            onChange(event.target.value ? event.target.value === "true" : undefined)
          }
        >
          <option value="">未填</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </NativeSelect>
      );
      break;
    case "select":
      control = (
        <SingleSelect
          id={id}
          field={field}
          value={value}
          error={error}
          onChange={onChange}
        />
      );
      break;
    case "multiselect":
      control = (
        <MultiSelect
          field={field}
          selected={Array.isArray(value) ? value : []}
          onChange={(next) => onChange(next.length > 0 ? next : undefined)}
        />
      );
      break;
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label
        htmlFor={field.kind === "multiselect" ? undefined : id}
        data-required={field.required ? "true" : undefined}
      >
        {field.label}
      </Label>
      {control}
      {message && <p className="text-xs text-destructive">{message}</p>}
    </div>
  );
}

// 用浏览器自带的下拉框：手机上会调出系统原生的选择器，比自绘的更顺手。
// quiet 是工具栏里用的样子：看起来就是一行文字，点开才选，不占地方。
export function NativeSelect({
  className,
  quiet = false,
  ...props
}: React.ComponentProps<"select"> & { quiet?: boolean }) {
  return (
    <div className="relative">
      <select
        className={cn(
          "h-10 w-full appearance-none rounded-xl pr-9 pl-3.5 text-base md:text-sm",
          field,
          quiet &&
            "h-9 w-auto rounded-full border-transparent bg-transparent pr-8 pl-3 text-sm text-muted-foreground hover:bg-muted/70 hover:text-foreground",
          className,
        )}
        {...props}
      />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

function SingleSelect({
  id,
  field,
  value,
  error,
  onChange,
}: {
  id: string;
  field: FieldDef;
  value: FieldValue;
  error?: string;
  onChange: (value: FieldValue) => void;
}) {
  const current = typeof value === "string" || typeof value === "number" ? String(value) : "";
  const options = field.options ?? [];
  const known = options.some((option) => option.value === current);
  // 现在的值不在候选项里，说明是之前自己填的，直接显示成输入框。
  const [custom, setCustom] = useState(field.allowCustom === true && current !== "" && !known);

  if (field.allowCustom && custom) {
    return (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          value={known ? "" : current}
          placeholder="自己填写"
          onChange={(event) => onChange(event.target.value.trim() || undefined)}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setCustom(false);
            // 从“自己填写”切回下拉框时，如果原来的值不是候选项就清掉
            if (!known) onChange(undefined);
          }}
        >
          改为选择
        </Button>
      </div>
    );
  }

  return (
    <NativeSelect
      id={id}
      value={known ? current : ""}
      aria-invalid={Boolean(error)}
      onChange={(event) => {
        const next = event.target.value;
        if (next === CUSTOM) setCustom(true);
        else onChange(next || undefined);
      }}
    >
      <option value="">未填</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
      {field.allowCustom && <option value={CUSTOM}>自己填写…</option>}
    </NativeSelect>
  );
}
