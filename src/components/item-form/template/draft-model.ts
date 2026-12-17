// 类别字段表单的草稿的纯计算（不依赖 React）：同层相邻行定位、行移动、删除计数、按行挑错误、拼提交内容、新加的行的编号。
// 给 use-template-draft.ts 用，单独配单元测试。
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import type { OwnFieldDraft } from "@/lib/templates/fields";

/** 表单里的一行。uid 只给界面认行用：挪动、删掉别的行之后，输入框里的内容不会串行。 */
export type DraftRow = OwnFieldDraft & { uid: string };

/**
 * 给表单里新加的一行造 uid（见上）。存过的行直接用它的 key，不用这个。
 * 不用 crypto.randomUUID：它只在安全来源（https、localhost）的页面上才有。开发时用局域网的地址打开
 * （npm run dev:lan，手机上用），randomUUID 根本不存在，一调用就抛错，“加一个字段”点了没反应。
 * getRandomValues 在哪种来源的页面上都有。
 */
export function newRowId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 同一层里，第 index 行往 direction 方向挨着的那一行在第几个。已经在头或尾时是 undefined。 */
export function neighborOf(
  fields: readonly Pick<OwnFieldDraft, "layer">[],
  index: number,
  direction: -1 | 1,
): number | undefined {
  const row = fields[index];
  if (!row) return undefined;
  const siblings = fields.flatMap((field, i) => (field.layer === row.layer ? i : []));
  return siblings[siblings.indexOf(index) + direction];
}

/** 把第 index 行在同一层里往前（-1）或往后（1）挪一位；挪不动时原样返回。 */
export function moveDraftField<T extends Pick<OwnFieldDraft, "layer">>(
  fields: readonly T[],
  index: number,
  direction: -1 | 1,
): T[] {
  const to = neighborOf(fields, index, direction);
  if (to === undefined) return [...fields];
  const next = [...fields];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

const ALL_LAYERS: readonly Layer[] = ["work", "edition", "item"];

/**
 * 这个类别能往哪几层上加字段：三层，去掉预制的定义里定死的（见 TemplateDef 的 closed）。
 * 内置的类别连着公共目录，基本信息和版本不能动，只能往藏品上加字段；自己建的三层都能加。
 */
export const layersOf = (builtIn: Pick<TemplateDef, "closed"> | undefined): Layer[] =>
  ALL_LAYERS.filter((layer) => !builtIn?.closed?.includes(layer));

/** 这次删掉了几个已经存过的字段：要提醒一声，填过的内容会跟着不见。 */
export function removedFieldCount(
  previous: readonly Pick<OwnFieldDraft, "key">[] | undefined,
  current: readonly Pick<OwnFieldDraft, "key">[],
): number {
  return (previous ?? []).filter((field) => !current.some((row) => row.key === field.key)).length;
}

/** 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出第 index 行自己的错误。 */
export function errorsAt(
  fieldErrors: Record<string, string>,
  index: number,
): Record<string, string> | undefined {
  const prefix = `${index}.`;
  const own = Object.entries(fieldErrors).filter(([key]) => key.startsWith(prefix));
  if (own.length === 0) return undefined;
  return Object.fromEntries(own.map(([key, message]) => [key.slice(prefix.length), message]));
}

/**
 * 整理成要交给服务器的结构：去掉全空的新增行和界面用的 uid。
 * 名字只有新建类别时用；内置的类别形态是定死的，不看表单上那一下。
 */
export function buildTemplateInput({
  builtIn,
  name,
  hasFormat,
  fields,
  suggestedTags,
}: {
  builtIn: TemplateDef | undefined;
  name: string;
  hasFormat: boolean;
  fields: readonly DraftRow[];
  suggestedTags: string[];
}) {
  return {
    name,
    hasFormat: builtIn ? builtIn.hasFormat : hasFormat,
    fields: fields
      .filter((row) => row.key || row.label.trim() !== "" || row.options.length > 0)
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- uid 只是界面认行用的，不交给服务器
      .map(({ uid, ...field }) => field),
    suggestedTags,
  };
}
