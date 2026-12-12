// 保存藏品时不查数据库的几条纯规矩：照片和主图的整理、数字版封面归属判断、版本层字段解析。
// 从 save/layers.ts 和 save/validate.ts 里抽出来，方便单独配单元测试。
import type { PhotoInput } from "../../media/types.ts";
import type { Format, TemplateDef } from "../../templates/definition.ts";
import { mergeErrors, parseLayer } from "../../templates/validation.ts";
import { isFormat } from "../../templates/values.ts";

/**
 * 整理照片清单：数字版没有实物照片，一律清空；实物版有照片但没指定主图或指定了多张时，默认第一张为主图。
 */
export function normalizeItemPhotos(
  photos: readonly PhotoInput[],
  format: Format | undefined,
): PhotoInput[] {
  if (format === "digital") return [];
  if (photos.length > 0 && photos.filter((photo) => photo.isCover).length !== 1) {
    return photos.map((photo, index) => ({ ...photo, isCover: index === 0 }));
  }
  return [...photos];
}

/**
 * 算这一次保存时版本的官方封面怎么处理：
 * 只有数字版且归自己所有（新建或自己填的版本）时才按提交值改（null 表示去掉封面）；
 * 其余情况返回 undefined（保持原样，不动版本封面）。
 */
export function resolveEditionCoverMediaId(
  format: Format | undefined,
  ownEdition: boolean,
  submittedCoverMediaId: string | null | undefined,
): string | null | undefined {
  return format === "digital" && ownEdition ? (submittedCoverMediaId ?? null) : undefined;
}

/**
 * 解析新建版本或修改自己填的版本时的版本层字段与形态。
 * - 新建版本：模板区分形态而没选形态时报错；
 * - 修改自己填的版本：提交里没带形态时保留原来的 storedFormat（兼容旧的无形态版本）。
 */
export function parseEditionLayerForSave({
  rawEdition,
  template,
  creating,
  storedFormat,
  fieldErrors,
}: {
  rawEdition: Record<string, unknown> | undefined;
  template: TemplateDef;
  creating: boolean;
  storedFormat: Format | null;
  fieldErrors: Record<string, string>;
}): { attributes: Record<string, unknown>; format: Format | undefined } {
  const parsed = parseLayer(rawEdition, template, "edition");
  let attributes = parsed.ok ? parsed.value : {};
  if (!parsed.ok) mergeErrors(fieldErrors, "edition", parsed.errors);

  if (creating) {
    const format = isFormat(attributes.format) ? attributes.format : undefined;
    if (template.hasFormat && !format) {
      fieldErrors["edition.format"] ??= "请选择实体还是数字";
    }
    return { attributes, format };
  }

  if (!isFormat(attributes.format) && storedFormat) {
    attributes = { ...attributes, format: storedFormat };
  }
  const format = isFormat(attributes.format) ? attributes.format : undefined;
  return { attributes, format };
}
