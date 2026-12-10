"use client";

// 明面上的两样：各层必填的字段（形态跟着它们，见 layout.formatOnSurface）和一句备注。
// 选填的都收在“更多信息”里，见 details-section.tsx。照片在 photo/photo-section.tsx。
import { Textarea } from "@/components/ui/textarea";
import { defaultFieldLabel } from "@/lib/templates/built-in";
import type { Layer } from "@/lib/templates/definition";
import type { FieldValue } from "@/components/item-form/fields/field-input";
import { FieldGrid, FieldInputs, Row } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";

const LAYERS: readonly Layer[] = ["work", "edition", "item"];

/**
 * 各层必填的字段和摆在明面上的形态。自带的书籍、唱片、游戏必填的只有名字，这一块整个不出；
 * 自建的模板里有标了必填的字段时才出来，出来的也只有必填的那几个。挑版本的时候先不出。
 */
export function SurfaceFields({
  form,
  layout,
  formatField,
  errorFor,
  setLayer,
}: {
  form: FormState;
  layout: FormLayout;
  formatField: React.ReactNode;
  errorFor: (key: string) => string | undefined;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
}) {
  const { required, formatOnSurface } = layout;
  if (!formatOnSurface && LAYERS.every((layer) => required[layer].length === 0)) return null;
  return (
    <FieldGrid className="motion-safe:rise-in">
      <FieldInputs layer="work" fields={required.work} values={form.work} errorFor={errorFor} setLayer={setLayer} />
      {formatOnSurface && formatField}
      <FieldInputs layer="edition" fields={required.edition} values={form.edition} errorFor={errorFor} setLayer={setLayer} />
      <FieldInputs layer="item" fields={required.item} values={form.item} errorFor={errorFor} setLayer={setLayer} />
    </FieldGrid>
  );
}

/**
 * 备注：你手里这一份的事都写在这儿，价格、新旧、放在哪儿，想怎么写就怎么写，不再一项一项地填。
 * 想不到要写什么，空着直接保存就行。
 */
export function NotesField({
  form,
  errorFor,
  setCommon,
}: {
  form: FormState;
  errorFor: (key: string) => string | undefined;
  setCommon: (key: keyof FormState["common"], value: string) => void;
}) {
  return (
    <Row
      label={defaultFieldLabel("notes")}
      error={errorFor("notes")}
      render={(id) => (
        <Textarea
          id={id}
          rows={2}
          placeholder="想记点什么？比如多少钱买的、放在哪儿"
          value={form.common.notes}
          onChange={(event) => setCommon("notes", event.target.value)}
        />
      )}
    />
  );
}
