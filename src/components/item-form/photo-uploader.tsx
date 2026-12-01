"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { useCoarsePointer } from "@/components/use-coarse-pointer";
import { UPLOAD_ACCEPT } from "@/lib/images/config";
import { createDraft, uploadPhoto } from "./upload";

/** 表单里的一张图。上传成功后才有服务器给的编号。 */
export interface PhotoDraft {
  // 在表单里区分每一张图的编号，和服务器无关
  key: string;
  name: string;
  file?: File;
  // 预览地址：新选的图先是本地地址，上传完成后换成服务器上的缩略图
  previewUrl: string;
  mediaId?: string;
  status: "uploading" | "done" | "error";
  error?: string;
}

interface PhotoUploaderProps {
  photos: PhotoDraft[];
  // 哪一张是主图，对应 PhotoDraft 的 key
  coverKey: string | null;
  onChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (key: string | null) => void;
  // 这一组的名字，给读屏软件用的
  label: string;
  // 外面已经有标题时把它藏起来，免得同一个名字出现两遍
  hideLabel?: boolean;
  hint?: string;
  // 最多几张。传 1 就是只要一张，再选图会替换掉原来的。
  max?: number;
}

/**
 * 拍照或者选图上传，可以调整顺序、指定主图。
 * 手机上多一个“拍照”按钮，点了直接调起后置摄像头；电脑上没有摄像头可调，不显示。
 */
export function PhotoUploader({
  photos,
  coverKey,
  onChange,
  onCoverChange,
  label,
  hideLabel = false,
  hint,
  max = 50,
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  // 照片一张接一张上传，先选的先传
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [draggingOver, setDraggingOver] = useState(false);
  // 正在拖着的是哪一张的 key
  const [dragKey, setDragKey] = useState<string | null>(null);
  // 异步上传结束时拿不到最新的 props，用 ref 记着当前的主图
  const coverRef = useRef(coverKey);
  useEffect(() => {
    coverRef.current = coverKey;
  }, [coverKey]);
  // 手机上多一个直接调起摄像头的“拍照”按钮
  const touch = useCoarsePointer();

  const patch = (key: string, changes: Partial<PhotoDraft>) =>
    onChange((previous) =>
      previous.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo)),
    );

  const upload = (draft: PhotoDraft) => {
    queue.current = queue.current.then(async () => {
      try {
        if (!draft.file) throw new Error("读不到这个文件");
        const { id, url } = await uploadPhoto(draft.file);
        URL.revokeObjectURL(draft.previewUrl);
        patch(draft.key, { status: "done", mediaId: id, previewUrl: url });
        // 第一张传完的图默认当主图
        if (coverRef.current === null) onCoverChange(draft.key);
      } catch (error) {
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

    // 只留一张的话，新图替换掉原来的
    if (replace) for (const photo of photos) URL.revokeObjectURL(photo.previewUrl);
    onChange(() => (replace ? drafts : [...photos, ...drafts]));
    if (replace) onCoverChange(drafts[0].key);
    for (const draft of drafts) if (draft.status === "uploading") upload(draft);
  };

  const remove = (key: string) => {
    const rest = photos.filter((photo) => photo.key !== key);
    onChange(() => rest);
    if (coverKey === key) onCoverChange(rest[0]?.key ?? null);
  };

  const move = (key: string, offset: number) => {
    onChange((previous) => {
      const from = previous.findIndex((photo) => photo.key === key);
      const to = from + offset;
      if (from < 0 || to < 0 || to >= previous.length) return previous;
      const next = [...previous];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  // 把拖着的那张放到目标所在的位置
  const dropOn = (targetKey: string) => {
    if (!dragKey) return;
    const from = photos.findIndex((photo) => photo.key === dragKey);
    const to = photos.findIndex((photo) => photo.key === targetKey);
    if (from >= 0 && to >= 0 && from !== to) {
      onChange((previous) => {
        const next = [...previous];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
    }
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

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      {!hideLabel && <p className="text-sm leading-none font-medium">{label}</p>}

      {photos.length > 0 && (
        <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6">
          {photos.map((photo, index) => (
            <li
              key={photo.key}
              draggable
              onDragStart={() => setDragKey(photo.key)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                dropOn(photo.key);
              }}
              className="group relative aspect-square overflow-hidden rounded-2xl bg-foreground/[0.04]"
            >
              <img
                src={photo.previewUrl}
                alt={photo.name}
                className="size-full object-cover"
              />
              {photo.status === "uploading" && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                  <Loader2Icon className="size-5 animate-spin" />
                </span>
              )}
              {photo.status === "error" && (
                <span
                  className="absolute inset-0 flex items-center justify-center bg-destructive/70 p-1 text-center text-xs text-white"
                  title={photo.error}
                >
                  {photo.error}
                </span>
              )}

              <button
                type="button"
                aria-label={photo.key === coverKey ? "这是主图" : `把 ${photo.name} 设为主图`}
                aria-pressed={photo.key === coverKey}
                disabled={photo.status !== "done"}
                onClick={() => onCoverChange(photo.key)}
                // 触屏上放大到 32 点，手指才点得中
                className="absolute top-1 left-1 rounded-full bg-black/50 p-1.5 text-white/85 outline-none transition-colors hover:text-white disabled:opacity-100 focus-visible:ring-3 focus-visible:ring-white/60 aria-pressed:bg-gold aria-pressed:text-[#2b2014] pointer-coarse:p-2"
              >
                <StarIcon
                  className={cn("size-3 pointer-coarse:size-4", photo.key === coverKey && "fill-current")}
                />
              </button>

              <button
                type="button"
                aria-label={`移除 ${photo.name}`}
                onClick={() => remove(photo.key)}
                className="absolute top-1 right-1 rounded-full bg-black/50 p-1.5 text-white/85 outline-none transition-colors hover:text-white focus-visible:ring-3 focus-visible:ring-white/60 pointer-coarse:p-2"
              >
                <XIcon className="size-3 pointer-coarse:size-4" />
              </button>

              <span className="absolute right-1 bottom-1 flex overflow-hidden rounded-full bg-black/50 text-white/85">
                <button
                  type="button"
                  aria-label={`${photo.name} 向前移`}
                  disabled={index === 0}
                  onClick={() => move(photo.key, -1)}
                  className="p-1 disabled:opacity-30 pointer-coarse:p-2"
                >
                  <ChevronLeftIcon className="size-3 pointer-coarse:size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`${photo.name} 向后移`}
                  disabled={index === photos.length - 1}
                  onClick={() => move(photo.key, 1)}
                  className="p-1 disabled:opacity-30 pointer-coarse:p-2"
                >
                  <ChevronRightIcon className="size-3 pointer-coarse:size-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {photos.length < max && (
        <div className="flex flex-col gap-3">
          {/* 手机上点了直接调起后置摄像头，一次拍一张 */}
          {touch && (
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary text-sm font-medium text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <CameraIcon className="size-4" />
              {photos.length === 0 ? "拍照" : "再拍一张"}
            </button>
          )}

          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDraggingOver(true);
            }}
            onDragLeave={() => setDraggingOver(false)}
            onDrop={onDropFiles}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1.5 rounded-3xl border border-dashed border-border px-4 py-9 text-center text-sm text-muted-foreground outline-none transition-[border-color,background-color] hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              draggingOver && "border-ring bg-foreground/[0.04]",
            )}
          >
            {touch ? (
              <span>从相册选，或者把图片拖到这里</span>
            ) : (
              <>
                <span>点击拍照或选择图片</span>
                <span className="text-xs">也可以直接把图片拖到这里</span>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={UPLOAD_ACCEPT}
              multiple={max > 1}
              className="sr-only"
              onChange={onPick}
            />
          </div>
        </div>
      )}

      {/* 摄像头专用的输入框：电脑上没有摄像头可调，不放它 */}
      {touch && (
        <input
          ref={cameraRef}
          type="file"
          accept={UPLOAD_ACCEPT}
          capture="environment"
          className="sr-only"
          onChange={onPick}
        />
      )}

      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
