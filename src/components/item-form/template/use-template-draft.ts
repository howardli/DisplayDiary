"use client";

// 一个类别的字段那张表单的内容（见 template-dialog.tsx）：新建类别时连名字一起填，或者改一个已有类别的字段。
// 内容是名字、区分不区分形态、各层的字段、常用标签，连同怎么改它们、怎么交出去存。纯计算在 draft-model.ts。
import { useState } from "react";
import { useAsyncAction } from "@/components/shared/use-async-action";
import { createCategoryAction } from "@/lib/categories/actions";
import type { CategoryInfo } from "@/lib/categories/model";
import { saveTemplateAction } from "@/lib/templates/actions";
import { builtInTemplate } from "@/lib/templates/built-in";
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import { checkFields, type OwnFieldDraft } from "@/lib/templates/fields";
import type { TemplateInfo } from "@/lib/templates/model";
import {
  buildTemplateInput,
  errorsAt as pickRowErrors,
  fitKind,
  layersOf,
  moveDraftField,
  neighborOf,
  newRowId,
  removedFieldCount,
  withByline,
  type DraftRow,
} from "./draft-model";

const newField = (layer: Layer): DraftRow => ({
  uid: newRowId(),
  layer,
  label: "",
  kind: "text",
  required: false,
  options: [],
  format: undefined,
});

const rowOf = (field: OwnFieldDraft): DraftRow => ({
  ...field,
  uid: field.key ?? newRowId(),
});

/** 存好以后交给外面的：改的是它的模板；新建类别时连刚建好的类别一起。 */
export interface SavedFields {
  template: TemplateInfo;
  category?: CategoryInfo;
}

/** 类别字段表单的内容和改它的办法。 */
export interface TemplateDraft {
  // 内置的类别（书籍、唱片、游戏）：只能往藏品上加字段，名字和形态是定死的
  builtIn: TemplateDef | undefined;
  // 能加字段的层
  layers: Layer[];
  // 类别的名字。只有新建类别时能填：已有的类别改名在“管理类别”里
  name: string;
  setName: (name: string) => void;
  hasFormat: boolean;
  setHasFormat: (on: boolean) => void;
  // 封面栏位的形状（宽高比）。null 是没挑过，按默认的来。只有自己建的类别能挑
  slot: number | null;
  setSlot: (ratio: number) => void;
  fields: DraftRow[];
  suggestedTags: string[];
  setSuggestedTags: (tags: string[]) => void;
  // 这次删掉了几个存过的字段：要提醒一声，填过的内容会跟着不见
  removed: number;
  error: string | null;
  pending: boolean;
  // 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出某一行自己的
  errorsAt: (index: number) => Record<string, string> | undefined;
  // 交上去没过关了几次。每多一次，表单把第一处没填好的滚到看得见的地方、把焦点挪过去（见 template-dialog.tsx）
  rejected: number;
  update: (index: number, change: Partial<DraftRow>) => void;
  // 把第 index 行勾成（或者去掉）署名。署名只有一个，勾上别的就去掉
  markByline: (index: number, on: boolean) => void;
  remove: (index: number) => void;
  add: (layer: Layer) => void;
  // 只在同一层里面挪
  move: (index: number, direction: -1 | 1) => void;
  canMove: (index: number, direction: -1 | 1) => boolean;
  submit: () => Promise<void>;
}

/** template 是要改的那个类别的模板，不给是新建类别。存好了调用 onSaved。 */
export function useTemplateDraft(
  template: TemplateInfo | undefined,
  onSaved: (saved: SavedFields) => void,
): TemplateDraft {
  // 有预制的定义的（见 built-in.ts）：名字、形态和它带的字段是定死的，这个空间只能往上加字段
  const builtIn = template ? builtInTemplate(template.id) : undefined;
  const [name, setName] = useState(template?.name ?? "");
  const [hasFormat, setHasFormat] = useState(template?.hasFormat ?? false);
  const [slot, setSlot] = useState<number | null>(template?.slot ?? null);
  const [fields, setFields] = useState<DraftRow[]>(() => (template?.fields ?? []).map(rowOf));
  const [suggestedTags, setSuggestedTags] = useState<string[]>(template?.suggestedTags ?? []);
  // 键是“第几个字段.哪一项”，和服务器那边一致
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [rejected, setRejected] = useState(0);
  const { pending, error, setError, run } = useAsyncAction();

  const layers = layersOf(builtIn);
  const removed = removedFieldCount(template?.fields, fields);
  const errorsAt = (index: number) => pickRowErrors(fieldErrors, index);

  const update = (index: number, change: Partial<DraftRow>) => {
    setFieldErrors({});
    // 改了类型的话，新类型用不上的东西跟着去掉（候选项、提示、单位、署名）
    setFields((list) =>
      list.map((field, i) => (i === index ? fitKind({ ...field, ...change }) : field)),
    );
  };
  const markByline = (index: number, on: boolean) => {
    setFieldErrors({});
    setFields((list) => withByline(list, index, on));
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

  // 没过关：哪个字段没填好写在它自己那一行底下；服务器另外说了一句的，写在表单底下，什么都没说的给一句兜底的。
  // 本地查出来的只有字段自己的错，表单底下不留话。
  // 那一行可能滚到了看不见的地方（手机上常在按钮后面），所以记一笔，让表单把它滚回来
  const refuse = (why: { error?: string | null; fieldErrors?: Record<string, string> }) => {
    setError(why.error === undefined ? "没有保存成功，请稍后再试" : why.error);
    setFieldErrors(why.fieldErrors ?? {});
    setRejected((count) => count + 1);
  };

  const submit = async () => {
    setFieldErrors({});
    const input = buildTemplateInput({ builtIn, name, hasFormat, fields, suggestedTags, slot });
    // 先在这里按同一套规则查一遍，错了马上指出来；服务器还会再查一遍
    const local = checkFields(input, { builtIn, previous: template?.fields });
    if (!local.ok) {
      refuse({ error: null, fieldErrors: local.errors });
      return;
    }
    const part = {
      hasFormat: input.hasFormat,
      fields: input.fields,
      suggestedTags: input.suggestedTags,
      slot: input.slot,
    };
    // 新建类别时连它的模板一起建；已有的只改它的字段
    if (!template) {
      const result = await run(() => createCategoryAction({ name, ...part }), {
        log: "新建类别没有成功",
      });
      if (!result) return;
      if (result.ok) onSaved({ template: result.template, category: result.category });
      else refuse(result);
      return;
    }
    const result = await run(() => saveTemplateAction({ id: template.id, ...part }), {
      log: "类别的字段没有保存成功",
    });
    if (!result) return;
    if (result.ok) onSaved({ template: result.template });
    else refuse(result);
  };

  return {
    builtIn,
    layers,
    name,
    setName,
    hasFormat,
    setHasFormat,
    slot,
    setSlot,
    fields,
    suggestedTags,
    setSuggestedTags,
    removed,
    error,
    pending,
    errorsAt,
    rejected,
    update,
    markByline,
    remove,
    add,
    move,
    canMove,
    submit,
  };
}
