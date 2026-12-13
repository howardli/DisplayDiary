"use client";

// 录入表单里排版用的小件：带标签的输入项、标签在左控件在右的一行、两列的格子、只能看的字段，
// 以及一层里的字段怎么成组画出来。
// 表单里几处共用的样式（几个里挑一个的小按钮、弹出来的列表）也定义在这儿。
import { useId } from "react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { fieldValueLabel } from "@/lib/templates/values";
import type { FieldDef, Layer } from "@/lib/templates/definition";
import { FieldInput } from "@/components/item-form/fields/field-input";
import type { FieldValue, FormValues } from "@/components/item-form/fields/values";
import type { FormNotice } from "./form-state";

// 几个里挑一个的小按钮（选类别、选形态、筛版本）共用的样式：选中那一块亮起来。
const chipClass =
  "h-8 rounded-full px-3.5 text-sm whitespace-nowrap transition-[background-color,color,box-shadow] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 pointer-coarse:min-h-10";
const chipOnClass = "bg-background text-foreground shadow-sm ring-1 ring-border/70";
const chipOffClass = "text-muted-foreground hover:text-foreground";
const chipTrackClass =
  "inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1";

export interface ChipRadioOption<T> {
  key: string;
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

/**
 * 一排里选一个的小按钮组（role="radiogroup"）：选类别、选形态、筛版本都用它。
 * tracked 为真时外层包一条淡色胶囊（默认），为假时直接排开（如版本筛选标签）。
 */
export function ChipRadioGroup<T>({
  label,
  options,
  value,
  onChange,
  tracked = true,
  className,
  itemClassName,
}: {
  label: string;
  options: readonly ChipRadioOption<T>[];
  value: T;
  onChange: (next: T) => void;
  tracked?: boolean;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(tracked ? chipTrackClass : "flex flex-wrap gap-2", className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(chipClass, selected ? chipOnClass : chipOffClass, itemClassName)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** 联想列表、标签这些跟着输入框弹出来的那一块的外壳。各自再添滚动（max-h、overflow）。 */
export const popupListClass =
  "absolute top-full z-20 mt-2 rounded-2xl bg-popover p-1.5 text-sm shadow-pop ring-1 ring-foreground/10 inset-shadow-[0_1px_0_var(--rim)]";

/**
 * 选中作品或版本时带出来的一个字段：小字的标签，下面是它的值。
 * 自己录的和从目录里选中的用的是同一套字段，只是一个画成输入框（FieldInput），一个是这里。
 * 要放在一个 dl 里面（见 LockedFields）。
 */
export function LockedField({
  field,
  value,
  className,
}: {
  field: FieldDef;
  value: FieldValue;
  className?: string;
}) {
  return (
    <div
      data-slot="locked-field"
      data-field={field.key}
      className={cn("flex min-w-0 flex-col gap-0.5", className)}
    >
      <dt className="text-xs text-muted-foreground">{field.label}</dt>
      <dd className="min-w-0 break-words text-sm leading-relaxed">{fieldValueLabel(field, value)}</dd>
    </div>
  );
}

/**
 * 标签在左、控件在右的一行：电脑上是两列，手机上标签排在控件上面。
 * 你手里这一份的几样（照片、备注）和“更多信息”的入口都这样排，比一组组带着小标题的块安静。
 */
export function Row({
  label,
  error,
  render,
}: {
  label: string;
  error?: string;
  // 接收控件的 id，把它交给里面的 input 或者 textarea
  render: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    // 标签对齐到控件的第一行：控件多半是 44 点高，字排在正中
    <div className="grid gap-2 sm:grid-cols-[4.5em_1fr] sm:gap-5">
      <Label htmlFor={id} className="text-muted-foreground sm:h-11 sm:items-center">
        {label}
      </Label>
      <div className="flex min-w-0 flex-col gap-2">
        {render(id)}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}

/** 一个带标签的输入项。控件通过 id 和标签关联起来。 */
export function Field({
  label,
  error,
  hint,
  render,
}: {
  label: string;
  error?: string;
  // 控件下面的一句说明
  hint?: string;
  // 接收控件的 id，把它交给里面的 input 或者 select
  render: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      {render(id)}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : (
        hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** 一组字段，宽的时候排两列。 */
export function FieldGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("grid gap-x-6 gap-y-5 sm:grid-cols-2", className)}>{children}</div>;
}

/** “更多信息”里一组的名字：字距拉开的一行小字（label-caps），下面是这一组的字段。 */
export function Group({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="label-caps">{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

/** 选中作品或版本时带出来的几个字段。要放在一个 dl 里面，由外面决定怎么排（见 details-section.tsx 的 CatalogData）。 */
export function LockedFields({ fields, values }: { fields: FieldDef[]; values: FormValues }) {
  return fields.map((field) => <LockedField key={field.key} field={field} value={values[field.key]} />);
}

/** 某一层的几个能填的字段，各带着自己的错误信息。 */
export function FieldInputs({
  layer,
  fields,
  values,
  errorFor,
  setLayer,
}: {
  layer: Layer;
  fields: FieldDef[];
  values: FormValues;
  errorFor: (key: string) => string | undefined;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
}) {
  return fields.map((field) => (
    <FieldInput
      key={field.key}
      field={field}
      value={values[field.key]}
      error={errorFor(`${layer}.${field.key}`)}
      onChange={(value) => setLayer(layer, field.key, value)}
    />
  ));
}

/** 表单顶上的一句提示，比如贴的豆瓣链接刚刚收录进了目录。 */
export function NoticeLine({ notice }: { notice: FormNotice }) {
  return (
    <p role="status" className="rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed">
      {notice.text}
    </p>
  );
}
