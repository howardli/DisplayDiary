"use client";

// 模板表单里字段的一行（见 layer-section.tsx）：名称、类型、必不必填；单选多选还有候选项；
// 区分形态的模板里，藏品层的字段还能只给一种形态用。
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";
import {
  FIELD_KIND_LABELS,
  FIELD_LABEL_MAX,
  OPTIONS_MAX,
  isChoice,
  type OwnFieldDraft,
} from "@/lib/templates/fields";
import type { FieldKind, Format } from "@/lib/templates/definition";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ChipsInput } from "@/components/item-form/fields/chips-input";

const KINDS = Object.keys(FIELD_KIND_LABELS) as FieldKind[];

interface FieldRowProps {
  field: OwnFieldDraft;
  error?: Record<string, string>;
  lockKind: boolean;
  hasFormat: boolean;
  canUp: boolean;
  canDown: boolean;
  onChange: (change: Partial<OwnFieldDraft>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}


// 一行一个字段：名称、类型、必不必填；单选多选还有候选项；区分形态的模板里，藏品层的字段还能只给一种形态用。
export function FieldRow({
  field,
  error,
  lockKind,
  hasFormat,
  canUp,
  canDown,
  onChange,
  onMove,
  onRemove,
}: FieldRowProps) {
  const labelError = error?.label;
  return (
    // 没填好时记上一笔：交上去以后表单要把第一处没填好的滚到看得见的地方（见 template-dialog.tsx）
    <div
      data-invalid={Boolean(error) || undefined}
      className="flex flex-col gap-2 rounded-2xl border border-border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="字段的名称"
          placeholder="字段的名称"
          value={field.label}
          maxLength={FIELD_LABEL_MAX}
          aria-invalid={Boolean(labelError)}
          className="min-w-32 flex-1"
          onChange={(event) => onChange({ label: event.target.value })}
        />
        <NativeSelect
          aria-label="字段的类型"
          value={field.kind}
          disabled={lockKind}
          title={lockKind ? "类型存过之后就不能改了，要换就删了重新加" : undefined}
          className="w-auto"
          onChange={(event) => {
            const kind = event.target.value as FieldKind;
            // 候选项只对单选和多选有意义，换成别的类型就丢掉
            onChange(isChoice({ kind }) ? { kind } : { kind, options: [] });
          }}
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {FIELD_KIND_LABELS[kind]}
            </option>
          ))}
        </NativeSelect>
        <label className="flex h-10 cursor-pointer items-center gap-1.5 text-sm">
          <Checkbox
            checked={field.required}
            onCheckedChange={(checked) => onChange({ required: checked === true })}
          />
          必填
        </label>
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="往上挪"
            disabled={!canUp}
            onClick={() => onMove(-1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="往下挪"
            disabled={!canDown}
            onClick={() => onMove(1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="删掉这个字段"
            onClick={onRemove}
          >
            <XIcon />
          </Button>
        </div>
      </div>

      {isChoice(field) && (
        <ChipsInput
          aria-label="候选项"
          value={field.options}
          onChange={(options) => onChange({ options })}
          placeholder="候选项，输入后回车添加"
          max={OPTIONS_MAX}
        />
      )}

      {field.layer === "item" && hasFormat && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">用于</span>
          <NativeSelect
            aria-label="用于哪种形态"
            value={field.format ?? ""}
            className="w-auto"
            onChange={(event) =>
              onChange({ format: (event.target.value || undefined) as Format | undefined })
            }
          >
            <option value="">实体和数字</option>
            <option value="physical">只有实体</option>
            <option value="digital">只有数字</option>
          </NativeSelect>
        </div>
      )}

      {error?.options && <p className="text-xs text-destructive">{error.options}</p>}
      {error?.label && <p className="text-xs text-destructive">{error.label}</p>}
      {error?.kind && <p className="text-xs text-destructive">{error.kind}</p>}
      {error?.layer && <p className="text-xs text-destructive">{error.layer}</p>}
    </div>
  );
}
