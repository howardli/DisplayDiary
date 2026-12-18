"use client";

// 模板表单里字段的一行（见 layer-section.tsx）：名称、类型、必不必填；单选多选还有候选项；
// 基本信息里的文本字段还能勾成署名。底下那一栏（提示、单位、给哪种形态用）在 field-extras.tsx。
// 换类型以后新类型用不上的会跟着去掉（见 use-template-draft.ts 的 update）。
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";
import {
  FIELD_KIND_LABELS,
  FIELD_LABEL_MAX,
  OPTIONS_MAX,
  isChoice,
  type OwnFieldDraft,
} from "@/lib/templates/fields";
import type { FieldKind } from "@/lib/templates/definition";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ChipsInput } from "@/components/item-form/fields/chips-input";
import { FieldExtras, hasExtras } from "./field-extras";

const KINDS = Object.keys(FIELD_KIND_LABELS) as FieldKind[];

interface FieldRowProps {
  field: OwnFieldDraft;
  error?: Record<string, string>;
  lockKind: boolean;
  hasFormat: boolean;
  canUp: boolean;
  canDown: boolean;
  onChange: (change: Partial<OwnFieldDraft>) => void;
  // 勾成（或者去掉）署名
  onByline: (on: boolean) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

export function FieldRow({
  field,
  error,
  lockKind,
  hasFormat,
  canUp,
  canDown,
  onChange,
  onByline,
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
          onChange={(event) => onChange({ kind: event.target.value as FieldKind })}
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {FIELD_KIND_LABELS[kind]}
            </option>
          ))}
        </NativeSelect>
        {/* 两个勾选框挨在一起：窄屏上放不下时它们一起换到下一行，不被拆开 */}
        <div className="flex items-center gap-4">
          <label className="flex h-10 cursor-pointer items-center gap-1.5 text-sm">
            <Checkbox
              checked={field.required}
              onCheckedChange={(checked) => onChange({ required: checked === true })}
            />
            必填
          </label>
          {field.layer === "work" && field.kind === "text" && (
            // 署名：卡片上标题下先写这一项；名字和它都对上才算同一样东西（说明在基本信息那一组的标题下面）
            <label className="flex h-10 cursor-pointer items-center gap-1.5 text-sm">
              <Checkbox
                checked={field.byline === true}
                onCheckedChange={(checked) => onByline(checked === true)}
              />
              署名
            </label>
          )}
        </div>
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

      {hasExtras(field, hasFormat) && <FieldExtras field={field} hasFormat={hasFormat} onChange={onChange} />}

      {error?.options && <p className="text-xs text-destructive">{error.options}</p>}
      {error?.byline && <p className="text-xs text-destructive">{error.byline}</p>}
      {error?.label && <p className="text-xs text-destructive">{error.label}</p>}
      {error?.kind && <p className="text-xs text-destructive">{error.kind}</p>}
      {error?.layer && <p className="text-xs text-destructive">{error.layer}</p>}
    </div>
  );
}
