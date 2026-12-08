import "server-only";
// 保存的第二步：定下作品层、版本层各记什么。在已有的作品下自己填的版本，资料和它名下某个一模一样时用那个，不建重复的。
// 新建的作品哪怕和已有的是同一样东西也照样另成一个：并不并由人在藏品上确认（见 queries/merge.ts），保存时不认。
// 这一步只把字段上的错记进 fieldErrors，由 validate.ts 核完剩下的一起回给表单。只能在服务器端使用。
import { mergeErrors, parseLayer } from "../../templates/validation.ts";
import { findSameEdition } from "../queries/same-edition.ts";
import type { Saving } from "./context.ts";
import { isFormat } from "../../templates/values.ts";

export async function resolveLayers(saving: Saving): Promise<void> {
  const { spaceId, template, payload } = saving;
  const { fieldErrors } = saving;

  // ---------- 版本这一层 ----------
  // 版本还没有就是新建一个自己的：在已有的作品下自己填的，手填新建的，把旧藏品改成标品的，都在这里。
  // 在已有的作品下自己填的先看看它名下有没有资料一模一样的版本：有就用那个，不再建一个重复的
  if (template.hasEdition && saving.editionId === null) {
    const editionLayer = parseLayer(payload.edition, template, "edition");
    if (editionLayer.ok) saving.editionAttributes = editionLayer.value;
    else mergeErrors(fieldErrors, "edition", editionLayer.errors);
    saving.format = isFormat(saving.editionAttributes.format)
      ? saving.editionAttributes.format
      : undefined;
    if (template.hasFormat && !saving.format) {
      fieldErrors["edition.format"] ??= "请选择实体还是数字";
    }

    if (saving.workId !== null && Object.keys(fieldErrors).length === 0) {
      const same = await findSameEdition(spaceId, saving.workId, saving.editionAttributes);
      if (same) {
        // 和已有的版本一模一样：当它是选用了现成的版本，这一层不改
        saving.editionId = same.editionId;
        saving.editionOwned = same.owned;
        saving.format = same.format ?? undefined;
        saving.reused = true;
        saving.note = "reused";
      }
    }
  } else if (template.hasEdition && saving.editionOwned) {
    // 自己填过的版本：按提交的内容更新。目录里的版本只能引用，不动它
    const editionLayer = parseLayer(payload.edition, template, "edition");
    if (editionLayer.ok) saving.editionAttributes = editionLayer.value;
    else mergeErrors(fieldErrors, "edition", editionLayer.errors);
    // 提交的里没带形态时留着原来的：以前录的、没带形态的版本不选形态也能存
    if (!isFormat(saving.editionAttributes.format) && saving.storedFormat) {
      saving.editionAttributes = { ...saving.editionAttributes, format: saving.storedFormat };
    }
    saving.format = isFormat(saving.editionAttributes.format)
      ? saving.editionAttributes.format
      : undefined;
  }

  // ---------- 作品这一层 ----------
  // 作品还没有就是新建。已经选定的是自己录的作品时也按提交的内容改；目录里的作品不动。
  // 新建的作品哪怕和已有的是同一样东西也照样另成一个自己录的：并不并由人在藏品上确认（见 queries/merge.ts）
  saving.handlesWork = template.hasEdition && (saving.workId === null || saving.workOwned);
  if (saving.handlesWork) {
    const workLayer = parseLayer(payload.work, template, "work");
    if (workLayer.ok) saving.workAttributes = workLayer.value;
    else mergeErrors(fieldErrors, "work", workLayer.errors);
  }
}
