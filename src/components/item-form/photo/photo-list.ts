// 表单里那一排照片的几样挪动（见 photo-uploader.tsx）：改一张的记录、往前或者往后挪一位、把拖着的一张放到另一张的位置上。
// 纯函数：都返回新的列表，不改动传进来的那一个；挪不了的时候把传进来的那一个原样交回去。
import { moveMatching } from "@/lib/core/list";
import type { PhotoDraft } from "./photo-draft";

/** 改一张照片的记录，比如传完了、出错了。 */
export function patchPhoto(
  list: PhotoDraft[],
  key: string,
  changes: Partial<PhotoDraft>,
): PhotoDraft[] {
  return list.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo));
}

/** 把一张照片往前（-1）或者往后（1）挪一位。已经在头上或者尾上，挪不了。 */
export function movePhoto(list: PhotoDraft[], key: string, offset: number): PhotoDraft[] {
  if (offset !== -1 && offset !== 1) return list;
  const from = list.findIndex((photo) => photo.key === key);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= list.length) return list;
  return moveMatching(list, (photo) => photo.key === key, offset);
}

/** 把拖着的那张（dragKey）放到 targetKey 所在的位置上。两张里有一张不在列表里，或者本来就是同一张，不动。 */
export function dropPhotoOn(
  list: PhotoDraft[],
  dragKey: string,
  targetKey: string,
): PhotoDraft[] {
  const from = list.findIndex((photo) => photo.key === dragKey);
  const to = list.findIndex((photo) => photo.key === targetKey);
  if (from < 0 || to < 0 || from === to) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
