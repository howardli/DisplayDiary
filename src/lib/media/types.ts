// 媒体模块交给别处用的类型。这里只有类型，服务器上的代码和浏览器里的代码都能加载。

import type { Media } from "../../db/schema.ts";

/**
 * 一张图怎么挂到藏品上：编号，和它是不是主图。
 * 表单提交上来的、保存时整理出来的（见 items/save/context.ts）、挂到藏品上的（见 mutations.ts）都是它。
 */
export interface PhotoInput {
  mediaId: string;
  isCover: boolean;
}

/** 删图片的文件时用得着的那几列（见 mutations.ts 的 deleteMediaFiles）。 */
export type MediaFileKeys = Pick<Media, "id" | "originalKey" | "mediumKey" | "thumbKey">;
