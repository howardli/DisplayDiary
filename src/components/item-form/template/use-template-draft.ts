"use client";

// 新建或修改模板的表单内容（见 template-dialog.tsx）：名字、区分不区分形态、各层的字段、常用标签，
// 连同怎么改它们、怎么交出去存。纯计算（同层移动、错误提取、提交组装）在 draft-model.ts。
import { useState } from "react";
import { useAsyncAction } from "@/components/shared/use-async-action";
import { saveTemplateAction } from "@/lib/templates/actions";
import { builtInTemplate } from "@/lib/templates/built-in";
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import { checkFields, type OwnFieldDraft } from "@/lib/templates/fields";
import type { TemplateInfo } from "@/lib/templates/model";
import {
  buildTemplateInput,
  errorsAt as pickRowErrors,
  layersOf,
  moveDraftField,
  neighborOf,
  removedFieldCount,
  type DraftRow,
} from "./draft-model";

const newField = (layer: Layer): DraftRow => ({
  uid: crypto.randomUUID(),
  layer,
  label: "",
  kind: "text",
  required: false,
  options: [],
  format: undefined,
});

const rowOf = (field: OwnFieldDraft): DraftRow => ({
  ...field,
  uid: field.key ?? crypto.randomUUID(),
});

/** 模板表单的内容和改它的办法。 */
export interface TemplateDraft {
  // 自带的那个部分，没有就是自己建的模板
  builtIn: TemplateDef | undefined;
  // 能加字段的层
  layers: Layer[];
  name: string;
  setName: (name: string) => void;
  hasFormat: boolean;
  setHasFormat: (on: boolean) => void;
  fields: DraftRow[];
  suggestedTags: string[];
  setSuggestedTags: (tags: string[]) => void;
  // 这次删掉了几个存过的字段：要提醒一声，填过的内容会跟着不见
  removed: number;
  error: string | null;
  pending: boolean;
  // 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出某一行自己的
  errorsAt: (index: number) => Record<string, string> | undefined;
  update: (index: number, change: Partial<DraftRow>) => void;
  remove: (index: number) => void;
  add: (layer: Layer) => void;
  // 只在同一层里面挪
  move: (index: number, direction: -1 | 1) => void;
  canMove: (index: number, direction: -1 | 1) => boolean;
  submit: () => Promise<void>;
}

/** template 是要改的模板，不给是新建。存好了调用 onSaved。 */
export function useTemplateDraft(
  template: TemplateInfo | undefined,
  onSaved: (template: TemplateInfo) => void,
): TemplateDraft {
  const builtIn = template?.builtIn ? builtInTemplate(template.id) : undefined;
  const [name, setName] = useState(template?.name ?? "");
  const [hasFormat, setHasFormat] = useState(template?.hasFormat ?? false);
  const [fields, setFields] = useState<DraftRow[]>(() => (template?.fields ?? []).map(rowOf));
  const [suggestedTags, setSuggestedTags] = useState<string[]>(template?.suggestedTags ?? []);
  // 键是“第几个字段.哪一项”，和服务器那边一致
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const { pending, error, setError, run } = useAsyncAction();

  const layers = layersOf(template);
  const removed = removedFieldCount(template?.fields, fields);
  const errorsAt = (index: number) => pickRowErrors(fieldErrors, index);

  const update = (index: number, change: Partial<DraftRow>) => {
    setFieldErrors({});
    setFields((list) => list.map((field, i) => (i === index ? { ...field, ...change } : field)));
  };
  const remove = (index: number) => {
    setFieldErrors({});
    setFields((list) => list.filter((_, i) => i !== index));
  };
  const add = (layer: Layer) => setFields((list) => [...list, newField(layer)]);
  const move = (index: number, direction: -1 | 1) => {
    setFieldErrors({});
    setFields((list) => moveDraftField(list, index, direction));
  };
  const canMove = (index: number, direction: -1 | 1) =>
    neighborOf(fields, index, direction) !== undefined;

  const submit = async () => {
    setFieldErrors({});
    const input = buildTemplateInput({ template, builtIn, name, hasFormat, fields, suggestedTags });
    // 先在这里按同一套规则查一遍，错了马上指出来；服务器还会再查一遍
    const local = checkFields(input, { builtIn, previous: template?.fields });
    if (!local.ok) {
      setError(null);
      setFieldErrors(local.errors);
      return;
    }
    const result = await run(() => saveTemplateAction(input), { log: "模板没有保存成功" });
    if (!result) return;
    if (result.ok) onSaved(result.template);
    else {
      setError(result.error ?? "没有保存成功，请稍后再试");
      setFieldErrors(result.fieldErrors ?? {});
    }
  };

  return {
    builtIn,
    layers,
    name,
    setName,
    hasFormat,
    setHasFormat,
    fields,
    suggestedTags,
    setSuggestedTags,
    removed,
    error,
    pending,
    errorsAt,
    update,
    remove,
    add,
    move,
    canMove,
    submit,
  };
}
