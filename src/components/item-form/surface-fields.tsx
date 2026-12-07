"use client";

// 明面上的一部分：入手日期（编辑时还有失去日期）、各层必填的字段、形态，后面跟着一句备注。
// 选填的都收在“更多信息”里，见 details-section.tsx。
import type { ReactNode } from "react";
import { Textarea } from "@/components/ui/textarea";
import { defaultFieldLabel } from "@/lib/templates/built-in";
import type { Layer } from "@/lib/templates/definition";
import { DateField } from "@/components/item-form/fields/date-field";
import type { FieldValue } from "@/components/item-form/fields/field-input";
import { Field, FieldInputs } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";

/** 入手日期、失去日期和各层必填的字段（形态跟着它们，见 layout.formatOnSurface）。挑版本的时候先不出。 */
export function SurfaceFields({
  form,
  layout,
  formatField,
  errorFor,
  setLayer,
  setCommon,
}: {
  form: FormState;
  layout: FormLayout;
  formatField: ReactNode;
  errorFor: (key: string) => string | undefined;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
  setCommon: (key: keyof FormState["common"], value: string) => void;
}) {
  const { editing, required, formatOnSurface } = layout;
  return (
    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      <Field
        label={defaultFieldLabel("acquiredAt")}
        render={(id) => (
          <DateField
            id={id}
            value={form.common.acquiredAt}
            onChange={(value) => setCommon("acquiredAt", value)}
          />
        )}
      />
      {/* 失去日期只在编辑时出：录的时候东西刚到手，谈不上失去 */}
      {editing && (
        <Field
          label={defaultFieldLabel("lostAt")}
          hint="不再拥有它的那一天：卖了、送人了、丢了都算"
          render={(id) => (
            <DateField
              id={id}
              value={form.common.lostAt}
              onChange={(value) => setCommon("lostAt", value)}
            />
          )}
        />
      )}
      <FieldInputs
        layer="work"
        fields={required.work}
        values={form.work}
        errorFor={errorFor}
        setLayer={setLayer}
      />
      {formatOnSurface && formatField}
      <FieldInputs
        layer="edition"
        fields={required.edition}
        values={form.edition}
        errorFor={errorFor}
        setLayer={setLayer}
      />
      <FieldInputs
        layer="item"
        fields={required.item}
        values={form.item}
        errorFor={errorFor}
        setLayer={setLayer}
      />
    </div>
  );
}

/** 备注：你手里这一份的事都写在这儿，价格、新旧、放在哪儿，想怎么写就怎么写，不再一项一项地填。 */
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
    <Field
      label={defaultFieldLabel("notes")}
      error={errorFor("notes")}
      render={(id) => (
        <Textarea
          id={id}
          rows={3}
          placeholder="想记什么都可以，比如 多少钱买的、新旧、放在哪儿"
          value={form.common.notes}
          onChange={(event) => setCommon("notes", event.target.value)}
        />
      )}
    />
  );
}
