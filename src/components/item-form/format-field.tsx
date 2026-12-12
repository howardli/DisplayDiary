"use client";

// “形态”那一项：实体还是数字。记在藏品层，任何时候都能自由切换。
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { FORMAT_LABELS, type Format, type TemplateDef } from "@/lib/templates/definition";
import { ChipRadioGroup } from "./form-bits";
import type { FormLayout } from "./form-layout";

export function FormatField({
  template,
  layout,
  error,
  chooseFormat,
}: {
  template: TemplateDef;
  layout: FormLayout;
  // 服务器指出来的错
  error?: string;
  chooseFormat: (next: Format) => void;
}) {
  const { format, choosing, formatOnSurface } = layout;
  // 收在“更多信息”里时占满一行：一排开关放在半栏里显得挤
  const span = cn(!formatOnSurface && "sm:col-span-2");
  if (!template.hasFormat || choosing) return null;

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
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
