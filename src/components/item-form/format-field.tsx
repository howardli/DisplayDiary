"use client";

// “形态”那一项：实体还是数字。能改时是一排开关；选中的版本带着形态时，它是带出来的，只能看。
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { FORMAT_FIELD, FORMAT_LABELS, type Format, type TemplateDef } from "@/lib/templates/definition";
import { ChipRadioGroup, LockedField } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";

export function FormatField({
  template,
  layout,
  form,
  error,
  chooseFormat,
}: {
  template: TemplateDef;
  layout: FormLayout;
  form: FormState;
  // 服务器指出来的错
  error?: string;
  chooseFormat: (next: Format) => void;
}) {
  const { format, choosing, formatLocked, formatOnSurface } = layout;
  // 收在“更多信息”里时占满一行：一排开关放在半栏里显得挤
  const span = cn(!formatOnSurface && "sm:col-span-2");
  if (!template.hasFormat || choosing) return null;

  if (formatLocked) {
    return (
      <dl className="contents">
        <LockedField field={FORMAT_FIELD} value={format} className={span} />
      </dl>
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-2", span)}>
      <Label>形态</Label>
      <ChipRadioGroup
        label="形态"
        options={(["physical", "digital"] as const).map((value) => ({
          key: value,
          value,
          label: FORMAT_LABELS[value],
        }))}
        value={format}
        onChange={(next) => {
          if (next) chooseFormat(next);
        }}
        className="h-10 w-fit flex-nowrap pointer-coarse:h-11"
        itemClassName="px-5 duration-200 disabled:pointer-events-none pointer-coarse:min-h-0 pointer-coarse:h-9"
      />
      {/* 目录里的版本没带形态：不选也能存，选了就是照着它填一个自己的版本 */}
      {form.mode === "existing" && form.editionSource === "catalog" && !format && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          这个版本没记是实体还是数字，不选也能存。
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
