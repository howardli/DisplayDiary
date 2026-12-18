"use client";

// 模板表单里一个字段那一行底下的一栏（见 field-row.tsx）：提示（只有文本、数字、多选有地方显示）、单位（只有数字）、
// 给哪种形态用（区分形态的模板的藏品层）。窄屏上放不下时各自换行。
import { FIELD_HINT_MAX, FIELD_UNIT_MAX, showsHint, type OwnFieldDraft } from "@/lib/templates/fields";
import type { Format } from "@/lib/templates/definition";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface FieldExtrasProps {
  field: OwnFieldDraft;
  hasFormat: boolean;
  onChange: (change: Partial<OwnFieldDraft>) => void;
}

/** 这一栏里有没有东西要出。都没有时整栏不出，字段的那一行不留空边。 */
export const hasExtras = (field: OwnFieldDraft, hasFormat: boolean): boolean =>
  showsHint(field) || (field.layer === "item" && hasFormat);

export function FieldExtras({ field, hasFormat, onChange }: FieldExtrasProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {showsHint(field) && (
        <label className="flex min-w-48 flex-1 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">提示</span>
          <Input
            aria-label="提示"
            value={field.placeholder ?? ""}
            maxLength={FIELD_HINT_MAX}
            placeholder="录的时候淡淡地写在框里，可以不填"
            onChange={(event) => onChange({ placeholder: event.target.value })}
          />
        </label>
      )}
      {field.kind === "number" && (
        <label className="flex w-32 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">单位</span>
          <Input
            aria-label="单位"
            value={field.unit ?? ""}
            maxLength={FIELD_UNIT_MAX}
            placeholder="比如 g"
            onChange={(event) => onChange({ unit: event.target.value })}
          />
        </label>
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
    </div>
  );
}
