// 保存藏品时不查数据库的几条纯规矩：照片和主图的整理、藏品层字段（含形态）解析。
// 从 save/validate.ts 里抽出来，方便单独配单元测试。
import type { PhotoInput } from "../../media/types.ts";
import type { Format, TemplateDef } from "../../templates/definition.ts";
import { mergeErrors, parseLayer } from "../../templates/validation.ts";
import { isFormat } from "../../templates/values.ts";

/**
 * 整理照片清单：有照片但没指定主图或指定了多张时，默认第一张为主图。
 */
export function normalizeItemPhotos(photos: readonly PhotoInput[]): PhotoInput[] {
  if (photos.length > 0 && photos.filter((photo) => photo.isCover).length !== 1) {
    return photos.map((photo, index) => ({ ...photo, isCover: index === 0 }));
  }
  return [...photos];
}

/**
 * 解析藏品层字段与形态：
 * - 区分形态的模板，先从提交内容里读出形态，再按这个形态解析其余藏品层字段；
 * - 没选形态或形态不合法时记一条 item.format 错误，字段按默认实体校验其余项。
 */
export function parseItemLayerForSave({
  rawItem,
  template,
  fieldErrors,
}: {
  rawItem: Record<string, unknown> | undefined;
  template: TemplateDef;
  fieldErrors: Record<string, string>;
}): { attributes: Record<string, unknown>; format: Format | undefined } {
  const format = template.hasFormat && isFormat(rawItem?.format) ? rawItem.format : undefined;
  const parsed = parseLayer(rawItem, template, "item", format);
  if (!parsed.ok) {
    mergeErrors(fieldErrors, "item", parsed.errors);
    if (template.hasFormat && !format) {
      fieldErrors["item.format"] = "请选择实体还是数字";
    }
  }
  return { attributes: parsed.ok ? parsed.value : {}, format };
}
