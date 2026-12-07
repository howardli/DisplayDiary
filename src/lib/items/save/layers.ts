import "server-only";
// 保存的第二步：定下作品层、版本层各记什么。能归到已有的作品、版本上的就归过去，不建重复的。
// 这一步只把字段上的错记进 fieldErrors，由 validate.ts 核完剩下的一起回给表单。只能在服务器端使用。
import { mergeErrors, parseLayer } from "../../templates/validation.ts";
import { fillBlanks } from "../../works/same-thing.ts";
import { findSameEdition, findSameThing } from "../queries/same-thing.ts";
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
  // 手填的认出了已有的作品时会归过去，那时就不归这里新建了（见下面）
  saving.handlesWork = template.hasEdition && (saving.workId === null || saving.workOwned);
  if (saving.handlesWork) {
    const workLayer = parseLayer(payload.work, template, "work");
    if (workLayer.ok) saving.workAttributes = workLayer.value;
    else mergeErrors(fieldErrors, "work", workLayer.errors);
  }

  // ---------- 要新建作品的：这样东西可能已经录过 ----------
  // 作品用户看不见，录重了也没法收拾，所以要新建作品时由系统按规矩先找一遍已有的（见 works/same-thing.ts），找到了就归到它下面：
  // 标题和基本信息以已有的为准，自己录的只把空着的补上（fillIn）；
  // 填的版本资料和它名下某个版本一模一样时，直接用那个版本，不然在它下面建一个新版本
  if (saving.handlesWork && saving.workId === null && Object.keys(fieldErrors).length === 0) {
    const found = await findSameThing(
      spaceId,
      template,
      { title: saving.title, attributes: saving.workAttributes },
      saving.editionAttributes,
    );
    if (found) {
      saving.workId = found.workId;
      saving.title = found.title;
      saving.workOwned = found.owned;
      saving.handlesWork = false;
      // 归到了已有的作品下：说一声，不然填的人不知道名字被换成了已有的写法
      saving.note = "adopted";
      if (found.editionId) {
        // 和已有的版本一模一样：当它是选用了现成的版本，作品和版本都不改
        saving.editionId = found.editionId;
        saving.editionOwned = found.editionOwned;
        saving.format = found.editionFormat ?? undefined;
        saving.reused = true;
      } else if (found.owned) {
        saving.fillIn = fillBlanks(template, found.attributes, saving.workAttributes);
      }
    }
  }
}
