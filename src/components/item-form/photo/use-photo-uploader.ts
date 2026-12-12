"use client";

// 选图上传时跟着照片走的那一摊状态和操作（见 photo-uploader.tsx）：
// 照片一张接一张上传，第一张传完的当主图；能调整顺序、指定主图、删掉，也能把电脑上的图拖进来。
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type RefObject } from "react";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { uploadPhoto } from "@/lib/api/upload";
import { createDraft, type PhotoDraft } from "./photo-draft";
import { dropPhotoOn, movePhoto, patchPhoto } from "./photo-list";

/** PhotoUploader 的状态和操作。照片格子（PhotoTile）和选图的那一块（PickArea）都从这里拿。 */
export interface PhotoControls {
  draggingOver: boolean;
  setDraggingOver: (over: boolean) => void;
  // 正在拖着的是哪一张的 key
  dragKey: string | null;
  setDragKey: (key: string | null) => void;
  // 手机上多一个直接调起摄像头的“拍照”按钮
  touch: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  cameraRef: RefObject<HTMLInputElement | null>;
  remove: (key: string) => void;
  // 往前或者往后挪一位
  move: (key: string, offset: number) => void;
  // 把拖着的那张放到 targetKey 所在的位置上
  dropOn: (targetKey: string) => void;
  // 电脑上把图片拖进来
  onDropFiles: (event: DragEvent<HTMLDivElement>) => void;
  // 从文件对话框或者摄像头选了图
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
}

export function usePhotoUploader({
  photos,
  coverKey,
  onChange,
  onCoverChange,
  max,
}: {
  photos: PhotoDraft[];
  // 哪一张是主图，对应 PhotoDraft 的 key
  coverKey: string | null;
  onChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (key: string | null) => void;
  // 最多几张。传 1 就是只要一张，再选图会替换掉原来的
  max: number;
}): PhotoControls {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  // 照片一张接一张上传，先选的先传
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [draggingOver, setDraggingOver] = useState(false);
  // 正在拖着的是哪一张的 key
  const [dragKey, setDragKey] = useState<string | null>(null);
  // 异步上传结束时拿不到最新的 props，用 ref 记着当前的主图和已被删掉的草稿
  const coverRef = useRef(coverKey);
  const removedKeys = useRef(new Set<string>());
  useEffect(() => {
    coverRef.current = coverKey;
  }, [coverKey]);
  // 手机上多一个直接调起摄像头的“拍照”按钮
  const touch = useCoarsePointer();

  const patch = (key: string, changes: Partial<PhotoDraft>) =>
    onChange((previous) => patchPhoto(previous, key, changes));

  const revokeBlob = (url: string) => {
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  };

  const upload = (draft: PhotoDraft) => {
    queue.current = queue.current.then(async () => {
      if (removedKeys.current.has(draft.key)) {
        revokeBlob(draft.previewUrl);
        return;
      }
      try {
        if (!draft.file) throw new Error("读不到这个文件");
        const { id, url } = await uploadPhoto(draft.file);
        revokeBlob(draft.previewUrl);
        if (removedKeys.current.has(draft.key)) return;
        patch(draft.key, { status: "done", mediaId: id, previewUrl: url });
        // 第一张传完的图默认当主图
        if (coverRef.current === null) onCoverChange(draft.key);
      } catch (error) {
        if (removedKeys.current.has(draft.key)) {
          revokeBlob(draft.previewUrl);
          return;
        }
        patch(draft.key, {
          status: "error",
          error: error instanceof Error ? error.message : "上传失败",
        });
      }
    });
  };

  const addFiles = (files: FileList | File[]) => {
    // 只留一张的话，新图替换掉原来的
    const replace = max === 1;
    const room = replace ? 1 : max - photos.length;
    const incoming = Array.from(files).slice(0, room);
    if (incoming.length === 0) return;

    const drafts = incoming.map(createDraft);

    if (replace) {
      for (const photo of photos) {
        removedKeys.current.add(photo.key);
        revokeBlob(photo.previewUrl);
      }
    }
    onChange((previous) => (replace ? drafts : [...previous, ...drafts].slice(0, max)));
    if (replace) onCoverChange(drafts[0].key);
    for (const draft of drafts) if (draft.status === "uploading") upload(draft);
  };

  const remove = (key: string) => {
    removedKeys.current.add(key);
    const target = photos.find((photo) => photo.key === key);
    if (target) revokeBlob(target.previewUrl);
    const rest = photos.filter((photo) => photo.key !== key);
    onChange((previous) => previous.filter((photo) => photo.key !== key));
    if (coverKey === key) onCoverChange(rest[0]?.key ?? null);
  };

  const move = (key: string, offset: number) =>
    onChange((previous) => movePhoto(previous, key, offset));

  // 把拖着的那张放到目标所在的位置上。两张里有一张不在、或者本来就是同一张时 dropPhotoOn 原样交回，不动
  const dropOn = (targetKey: string) => {
    if (!dragKey) return;
    onChange((previous) => dropPhotoOn(previous, dragKey, targetKey));
    setDragKey(null);
  };

  const onDropFiles = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDraggingOver(false);
    // 从预览格里拖过来的不算新文件
    if (dragKey) {
      setDragKey(null);
      return;
    }
    addFiles(event.dataTransfer.files);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) addFiles(event.target.files);
    // 清空，这样连续选同一个文件也会触发
    event.target.value = "";
  };

  return {
    draggingOver,
    setDraggingOver,
    dragKey,
    setDragKey,
    touch,
    inputRef,
    cameraRef,
    remove,
    move,
    dropOn,
    onDropFiles,
    onPick,
  };
}
