"use client";

// “形态”那一项：实体还是数字。能改时是一排开关；选中的版本带着形态时，它是带出来的，只能看。
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { FORMAT_FIELD, FORMAT_LABELS, type Format, type TemplateDef } from "@/lib/templates/definition";
import { LockedField } from "./form-bits";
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
    return (
      !template.hasFormat || choosing ? null : formatLocked ? (
        <LockedField
          field={FORMAT_FIELD}
          value={format}
          className={cn(!formatOnSurface && "sm:col-span-2")}
        />
      ) : (
        <div className={cn("flex min-w-0 flex-col gap-2", !formatOnSurface && "sm:col-span-2")}>
          <Label>形态</Label>
          <div
            role="radiogroup"
            aria-label="形态"
            className="inline-flex h-9 w-fit items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1 pointer-coarse:h-11"
          >
            {(["physical", "digital"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={format === value}
                onClick={() => chooseFormat(value)}
                className={cn(
                  "h-7 rounded-full px-5 text-sm outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none pointer-coarse:h-9",
                  format === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {FORMAT_LABELS[value]}
              </button>
            ))}
          </div>
          {/* 目录里的版本没带形态：不选也能存，选了就是照着它填一个自己的版本 */}
          {form.mode === "existing" && form.editionSource === "catalog" && !format && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              这个版本没记是实体还是数字，不选也能存。选了的话，就是照着它填一个你自己的版本，只改形态。
            </p>
          )}
          {error && (
            <p className="text-xs text-destructive">{error}</p>
          )}
        </div>
    )
  );
}
