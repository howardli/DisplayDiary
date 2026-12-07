"use client";

// 模板表单里的一层（基本信息、版本、藏品）：一句说明，加上这一层的字段，一行一个（见 field-row.tsx），
// 底下是“加一个字段”。
import { PlusIcon } from "lucide-react";
import { LAYER_LABELS } from "@/lib/templates/fields";
import type { Layer } from "@/lib/templates/definition";
import { Button } from "@/components/ui/button";
import { FieldRow } from "./field-row";
import type { TemplateDraft } from "./use-template-draft";

// 每一组上面的一句说明
const LAYER_HINTS: Record<Layer, string> = {
  work: "这样东西本身的资料，它的各个版本共用",
  edition: "同一样东西的不同发行，比如再版、复刻",
  item: "你手里的这一个",
};

export function LayerSection({ layer, draft }: { layer: Layer; draft: TemplateDraft }) {
  const { fields, hasFormat, errorsAt, update, move, remove, canMove, add } = draft;
            const rows = fields.flatMap((field, index) => (field.layer === layer ? [index] : []));
            const hint =
              layer === "edition" && fields.every((field) => field.layer !== "edition")
                ? "还没有字段。空着时每件藏品归到一个默认版本，录入时不用管这一层"
                : undefined;

  return (
    <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[13px] font-medium">{LAYER_LABELS[layer]}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {LAYER_HINTS[layer]}
            {layer === "edition" && hasFormat && "。第一项固定是“形态”，不用加"}
            {layer === "item" && hasFormat && "。可以按形态分开用"}
          </p>
          {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
        </div>

        {rows.map((index) => (
          <FieldRow
            key={fields[index].uid}
            field={fields[index]}
            error={errorsAt(index)}
            // 存过的字段类型不能再改
            lockKind={Boolean(fields[index].key)}
            hasFormat={hasFormat}
            canUp={canMove(index, -1)}
            canDown={canMove(index, 1)}
            onChange={(change) => update(index, change)}
            onMove={(direction) => move(index, direction)}
            onRemove={() => remove(index)}
          />
        ))}

        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => add(layer)}
            disabled={fields.length >= 30}
          >
            <PlusIcon /> 加一个字段
          </Button>
        </div>
      </section>
  );
}
