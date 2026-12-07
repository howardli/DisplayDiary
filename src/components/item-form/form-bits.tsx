"use client";

// 录入表单里排版用的小件：一组的小标题、带标签的输入项、两列的格子、只能看的字段、说明挂着哪个版本的栏，
// 以及一层里的字段怎么成组画出来。
// 表单里几处共用的样式（虚线框、像链接的按钮、选中的那一块）也定义在这儿。
import { useId } from "react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { editionSummary, fieldValueLabel } from "@/lib/templates/values";
import type { FieldDef, Layer, TemplateDef } from "@/lib/templates/definition";
import { FieldInput, type FieldValue, type FormValues } from "@/components/item-form/fields/field-input";
import type { FormNotice } from "./form-state";

/** 虚线的框：点开选图、把图拖进来的地方（见 photo/photo-uploader.tsx 的 PickArea），照片没展开时也是它。 */
export const dropzoneClass =
  "flex cursor-pointer flex-col items-center gap-1.5 rounded-3xl border border-dashed border-border px-4 py-9 text-center text-sm text-muted-foreground outline-none transition-[border-color,background-color] hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * 几个里挑一个的那种小按钮（选类别、筛版本）：圆角的一块，选中的反色。
 * 外面用 cn 把 chipClass 和 chipOnClass / chipOffClass 合起来。
 */
export const chipClass =
  "h-9 rounded-full border px-4 text-sm transition-[background-color,border-color,color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10";
export const chipOnClass = "border-primary bg-primary text-primary-foreground";
export const chipOffClass = "border-input text-muted-foreground hover:border-foreground/25 hover:text-foreground";

/** 联想列表、标签这些跟着输入框弹出来的那一块的外壳。各自再添滚动（max-h、overflow）。 */
export const popupListClass =
  "absolute top-full z-20 mt-2 rounded-2xl bg-popover p-1.5 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)] ring-1 ring-border";

/** 照片下面的虚线框，点了才展开上传。 */
export function AddPhotosPrompt({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn(dropzoneClass, "w-full")}>
      {children}
    </button>
  );
}

/**
 * 选中的作品或版本带出来的字段：标签和能填的字段一样，下面是一段带底色的文字，改不了。
 * 自己录的和从目录里选中的用的是同一套字段，只是一个是输入框，一个是这里。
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
      className={cn("flex min-w-0 flex-col gap-2", className)}
    >
      <Label data-required={field.required ? "true" : undefined}>{field.label}</Label>
      <p className="min-h-10 rounded-xl bg-foreground/[0.04] px-3.5 py-2.5 leading-relaxed">
        {fieldValueLabel(field, value)}
      </p>
    </div>
  );
}

/** 表单的一组。左边是小标题，后面拖一条细线，不用方框也分得清。 */
export function Section({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <h2 className="shrink-0 text-[13px] font-medium tracking-[0.2em]">{title}</h2>
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
        {extra}
      </div>
      {children}
    </section>
  );
}

/** 一条说明现在挂着哪个版本的栏：一句话，后面是版本的关键信息（灰字），右边一个按钮。 */
export function EditionBar({
  label,
  template,
  edition,
  children,
}: {
  // 说明现在挂着的是哪一个版本的一句话，比如“挂的是这个版本”
  label: string;
  template: TemplateDef;
  edition: FormValues;
  // 右边的操作，比如“换成别的版本”
  children: React.ReactNode;
}) {
  const summary = editionSummary(template, edition);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
      <span className="min-w-0 flex-1">
        {label}
        {summary && (
          <>
            ：<span className="text-muted-foreground">{summary}</span>
          </>
        )}
      </span>
      {children}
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
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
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
export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{children}</div>;
}

/** 选中作品或版本时带出来的字段：标签和能填的一样，带着值，只能看。 */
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
