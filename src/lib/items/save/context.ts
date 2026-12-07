// 保存藏品时各步骤共用的东西：一路定下来的数据（Saving）和回给表单的失败结果。这里只有类型。
import type { CategoryInfo } from "../../categories/model.ts";
import type { Attributes } from "../../templates/validation.ts";
import type { ItemPayload } from "../payload.ts";
import type { SaveNote } from "../save-note.ts";
import type { Format, TemplateDef } from "../../templates/definition.ts";

/** 不保存，把原因回给表单。error 是表单顶上的一句话；fieldErrors 的键是“层.字段名”，比如 edition.platform。 */
export interface SaveRefusal {
  ok: false;
  error?: string;
  fieldErrors?: Record<string, string>;
}

// note：保存时系统替人做了什么（认了亲、用的是已有的版本），保存完了要在页面上说一声，见 save-note.ts
export type SaveResult = { ok: true; id: string; note?: SaveNote } | SaveRefusal;

export interface PhotoInput {
  mediaId: string;
  isCover: boolean;
}

/** 修改时原来的藏品：它现在挂在哪个作品、哪个版本下。 */
export interface Current {
  itemId: string;
  // 现在所在的类别。认不出来时是 null，比如类别已经被删掉了
  category: CategoryInfo | null;
  workId: string | null;
  workTitle: string | null;
  editionId: string | null;
  // 版本层存的形态
  editionFormat: Format | null;
  // 作品和版本是不是归这个空间所有。公共目录里的不归，只能引用，不能改。
  workOwned: boolean;
  editionOwned: boolean;
  areaId: string | null;
}

/**
 * 保存过程中一路定下来的东西。每一步读前面几步填好的，再填自己负责的那几项：
 * prepare.ts 定挂在哪个作品、哪个版本下，layers.ts 定作品层和版本层记什么，validate.ts 核对剩下的几样，write.ts 写进库。
 */
export interface Saving {
  spaceId: string;
  payload: ItemPayload;
  // 要存进的类别和它用的模板。自由添加没有模板，按 FREE_TEMPLATE 来记
  target: CategoryInfo;
  template: TemplateDef;
  // 标签的名字。没传表示不改
  tagNames: string[] | null;
  // 修改时原来的藏品；新建时是 null
  current: Current | null;

  // ---------- 这次挂在哪个作品、哪个版本下（prepare.ts） ----------
  // owned 说的是归不归这个空间：归的能改，不归的（公共目录里的）只能引用
  workId: string | null;
  workOwned: boolean;
  editionId: string | null;
  editionOwned: boolean;
  // 藏品的展示标题：那样东西的名字
  title: string;
  // 现在挂着的版本原来的形态
  storedFormat: Format | null;

  // ---------- 作品层、版本层各记什么（layers.ts） ----------
  // 版本层存的形态
  format: Format | undefined;
  workAttributes: Attributes;
  editionAttributes: Attributes;
  // 这次用的是名下已有的版本（填的和它一模一样）：版本这一层不动，封面也不动
  reused: boolean;
  // 作品这一层归这里写：新建作品，或者按提交的内容改自己录的作品。
  // 归到了自己录的已有作品下时不是：那时标题和基本信息以原有的为准，只把空着的补上（fillIn）
  handlesWork: boolean;
  // 归到了自己录的已有作品下时，要补到作品上的空着的几项
  fillIn: Attributes | null;
  // 保存完了要在页面上说一声的
  note: SaveNote | undefined;

  // ---------- 藏品层（validate.ts） ----------
  // 各层字段上的错，攒齐了一起回给表单
  fieldErrors: Record<string, string>;
  itemAttributes: Attributes;
  // 表单里出了关联的编辑器时才带清单来（新建作品和修改自己录的作品时，见 item-form.tsx），带了才按它改
  relations: ItemPayload["relations"];
  photos: PhotoInput[];
  // 版本的封面，只有数字版、而且只有自己的版本能换：给了编号是换成它，null 是不要封面了，undefined 是不动它
  coverMediaId: string | null | undefined;
  // 每件藏品都要在一个盒子里
  areaId: string | null;
}

/** 要新建一个自己填的版本。 */
export const newEditionOf = (saving: Saving) =>
  saving.template.hasEdition && saving.editionId === null;

/** 自己填的版本按提交的内容更新。选来选去用的是同一个现成的版本时不改它。 */
export const ownEditionOf = (saving: Saving) =>
  saving.template.hasEdition && saving.editionId !== null && saving.editionOwned && !saving.reused;
