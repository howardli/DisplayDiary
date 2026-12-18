"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DateField } from "./date-field";
import { MultiSelect } from "./multi-select";
import type { FieldValue } from "./values";
import type { FieldDef } from "@/lib/templates/definition";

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
            // 右边给单位留出地方，单位有几个字就留多宽（单位是小一号的字）：长的，比如“分钟”，不压着填的数字
            style={
              field.unit ? { paddingRight: `calc(0.875rem + ${field.unit.length} * 0.75rem)` } : undefined
            }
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
        <DateField id={id} value={text} onChange={(next) => onChange(next || undefined)} />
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
        // 选填的字段，标签用淡一些的字：一眼看得出哪些是非填不可的
        className={field.required ? undefined : "text-muted-foreground"}
      >
        {field.label}
      </Label>
      {control}
      {error && <p className="text-xs text-destructive">{error}</p>}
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
  // 用户手动切到“自己填写”时记住这个意图；如果外部（如切底子或换版本）带进了非候选项的值，也自动显示为输入框
  const [custom, setCustom] = useState(false);
  const isCustom = field.allowCustom === true && (custom || (current !== "" && !known));

  if (isCustom) {
    return (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          value={known ? "" : current}
          placeholder="自己填写"
          onChange={(event) => {
            setCustom(true);
            onChange(event.target.value.trim() || undefined);
          }}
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
