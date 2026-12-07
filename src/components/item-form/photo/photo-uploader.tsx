"use client";

// 拍照或者选图上传的那一块：上面是照片的格子，下面是选图的那一块。状态和操作在 use-photo-uploader.ts。
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { UPLOAD_ACCEPT } from "@/lib/images/config";
import type { PhotoDraft } from "./photo-draft";
import { usePhotoUploader, type PhotoControls } from "./use-photo-uploader";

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
  const controls = usePhotoUploader({ photos, coverKey, onChange, onCoverChange, max });
  const { touch, cameraRef, onPick } = controls;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      {!hideLabel && <p className="text-sm leading-none font-medium">{label}</p>}

      {photos.length > 0 && (
        <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6">
          {photos.map((photo, index) => (
            <PhotoTile
              key={photo.key}
              photo={photo}
              index={index}
              last={index === photos.length - 1}
              coverKey={coverKey}
              onCoverChange={onCoverChange}
              controls={controls}
            />
          ))}
        </ul>
      )}

      {photos.length < max && (
        <PickArea controls={controls} count={photos.length} max={max} />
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

/** 照片的一格：图，上面有设为主图和移除，右下有向前移、向后移；能拖着和别的格子换位置。 */
function PhotoTile({
  photo,
  index,
  last,
  coverKey,
  onCoverChange,
  controls,
}: {
  photo: PhotoDraft;
  index: number;
  // 是不是排在最后
  last: boolean;
  coverKey: string | null;
  onCoverChange: (key: string | null) => void;
  controls: PhotoControls;
}) {
  const { remove, move, setDragKey, dropOn } = controls;
  return (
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
              disabled={last}
              onClick={() => move(photo.key, 1)}
              className="p-1 disabled:opacity-30 pointer-coarse:p-2"
            >
              <ChevronRightIcon className="size-3 pointer-coarse:size-4" />
            </button>
          </span>
        </li>
  );
}

/** 选图的那一块：手机上多一个“拍照”，点了直接调起后置摄像头；再往下是一块点开选图、也能把图拖进来的地方。 */
function PickArea({
  controls,
  count,
  max,
}: {
  controls: PhotoControls;
  // 已经有几张
  count: number;
  max: number;
}) {
  const { touch, draggingOver, setDraggingOver, inputRef, cameraRef, onDropFiles, onPick } = controls;
  return (
      <div className="flex flex-col gap-3">
        {/* 手机上点了直接调起后置摄像头，一次拍一张 */}
        {touch && (
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary text-sm font-medium text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <CameraIcon className="size-4" />
            {count === 0 ? "拍照" : "再拍一张"}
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
  );
}
