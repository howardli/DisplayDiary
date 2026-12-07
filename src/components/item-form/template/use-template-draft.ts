"use client";

// 新建或修改模板的表单内容（见 template-dialog.tsx）：名字、区分不区分形态、各层的字段、常用标签，
// 连同怎么改它们、怎么交出去存。字段一行行的改动都先改在本地，存的时候一次交给服务器；查出来的错记在哪一行也在这儿挑。
import { useState } from "react";
import { saveTemplateAction } from "@/lib/templates/actions";
import { builtInTemplate } from "@/lib/templates/built-in";
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import { checkFields, type OwnFieldDraft } from "@/lib/templates/fields";
import type { TemplateInfo } from "@/lib/templates/model";

/** 表单里的一行。uid 只给界面认行用：挪动、删掉别的行之后，输入框里的内容不会串行 */
export type Row = OwnFieldDraft & { uid: string };

const newField = (layer: Layer): Row => ({
  uid: crypto.randomUUID(),
  layer,
  label: "",
  kind: "text",
  required: false,
  options: [],
  format: undefined,
});

const rowOf = (field: OwnFieldDraft): Row => ({ ...field, uid: field.key ?? crypto.randomUUID() });

// 同一层里，第 index 行往 direction 方向挨着的那一行在第几个。没有（已经在头上了或者尾上了）时是 undefined
const neighborOf = (fields: Row[], index: number, direction: -1 | 1): number | undefined => {
  const layer = fields[index].layer;
  const siblings = fields.flatMap((field, i) => (field.layer === layer ? i : []));
  return siblings[siblings.indexOf(index) + direction];
};

// 自带的模板连着公共目录，基本信息和版本不能动，只能往藏品上加字段
const layersOf = (template: TemplateInfo | undefined): Layer[] =>
  template?.builtIn ? ["item"] : ["work", "edition", "item"];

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
  fields: Row[];
  suggestedTags: string[];
  setSuggestedTags: (tags: string[]) => void;
  // 这次删掉了几个存过的字段：要提醒一声，填过的内容会跟着不见
  removed: number;
  error: string | null;
  pending: boolean;
  // 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出某一行自己的
  errorsAt: (index: number) => Record<string, string> | undefined;
  update: (index: number, change: Partial<Row>) => void;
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
  // 自带的那个部分，没有就是自己建的模板
  const builtIn = template?.builtIn ? builtInTemplate(template.id) : undefined;
  const [name, setName] = useState(template?.name ?? "");
  const [hasFormat, setHasFormat] = useState(template?.hasFormat ?? false);
  const [fields, setFields] = useState<Row[]>(() => (template?.fields ?? []).map(rowOf));
  const [suggestedTags, setSuggestedTags] = useState<string[]>(template?.suggestedTags ?? []);
  const [error, setError] = useState<string | null>(null);
  // 键是“第几个字段.哪一项”，和服务器那边一致
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const layers = layersOf(template);
  // 这次删掉了几个存过的字段：要提醒一声，填过的内容会跟着不见
  const removed = (template?.fields ?? []).filter(
    (field) => !fields.some((row) => row.key === field.key),
  ).length;

  // 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出某一行自己的
  const errorsAt = (index: number): Record<string, string> | undefined => {
    const prefix = `${index}.`;
    const own = Object.entries(fieldErrors).filter(([key]) => key.startsWith(prefix));
    if (own.length === 0) return undefined;
    return Object.fromEntries(own.map(([key, message]) => [key.slice(prefix.length), message]));
  };

  const update = (index: number, change: Partial<Row>) => {
    // 内容一改，原来指出的错就对不上号了
    setFieldErrors({});
    setFields((list) => list.map((field, i) => (i === index ? { ...field, ...change } : field)));
  };
  const remove = (index: number) => {
    setFieldErrors({});
    setFields((list) => list.filter((_, i) => i !== index));
  };
  const add = (layer: Layer) => setFields((list) => [...list, newField(layer)]);
  // 只在同一层里面挪：字段记在哪一层是由它在哪一组决定的
  const move = (index: number, direction: -1 | 1) => {
    setFieldErrors({});
    setFields((list) => {
      const to = neighborOf(list, index, direction);
      if (to === undefined) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  };
  const canMove = (index: number, direction: -1 | 1) => neighborOf(fields, index, direction) !== undefined;

  const submit = async () => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    const input = {
      id: template?.id,
      name,
      hasFormat: builtIn ? builtIn.hasFormat : hasFormat,
      // 点了“加一个字段”又什么都没填的行不算数
      fields: fields
        .filter((row) => row.key || row.label.trim() !== "" || row.options.length > 0)
        // uid 只是界面里认行用的，不交给服务器
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 就是为了把它去掉
        .map(({ uid, ...field }) => field),
      suggestedTags,
    };
    try {
      // 先在这里按同一套规则查一遍，错了马上指出来；服务器还会再查一遍
      const local = checkFields(input, { builtIn, previous: template?.fields });
      if (!local.ok) {
        setFieldErrors(local.errors);
        return;
      }
      const result = await saveTemplateAction(input);
      if (result.ok) onSaved(result.template);
      else {
        setError(result.error ?? "没有保存成功，请稍后再试");
        setFieldErrors(result.fieldErrors ?? {});
      }
    } catch (error) {
      console.error("模板没有保存成功", error);
      setError("没有保存成功，请稍后再试");
    } finally {
      setPending(false);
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
