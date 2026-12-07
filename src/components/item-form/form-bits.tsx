"use client";

// 录入表单里排版用的小件：一组的小标题、带标签的输入项、两列的格子、只能看的字段，以及一层里的字段怎么成组画出来。
import Link from "next/link";
import { useId } from "react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { fieldValueLabel } from "@/lib/templates/values";
import type { FieldDef, Layer } from "@/lib/templates/definition";
import { FieldInput, type FieldValue, type FormValues } from "@/components/item-form/fields/field-input";
import type { FormNotice } from "./form-state";

/** 照片下面的虚线框，点了才展开上传。 */
export function AddPhotosPrompt({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-3xl border border-dashed border-border px-4 py-9 text-center text-sm text-muted-foreground outline-none transition-[border-color,background-color] hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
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

/** 一个带标签的输入项。控件通过 id 和标签关联起来。 */
export function Field({
  label,
  error,
  hint,
  className,
  render,
}: {
  label: string;
  error?: string;
  // 控件下面的一句说明
  hint?: string;
  className?: string;
  // 接收控件的 id，把它交给里面的 input 或者 select
  render: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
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
    <p
      role="status"
      className="flex flex-wrap items-center gap-x-1.5 rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed"
    >
      <span className="min-w-0 flex-1">
        {notice.text}
        {notice.href && " "}
      </span>
      {notice.href && (
        <Link
          href={notice.href}
          className="rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {notice.linkText ?? "看一看"}
        </Link>
      )}
    </p>
  );
}
