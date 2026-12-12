"use client";

// 拍照或者选图上传的那一条：一排小方块，已有的照片一张一块，最后一块虚线的是加照片。状态和操作在 use-photo-uploader.ts。
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ImagePlusIcon,
  Loader2Icon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { UPLOAD_ACCEPT } from "@/lib/images/config";
import { MAX_PHOTOS } from "@/lib/add/flow";
import type { PhotoDraft } from "./photo-draft";
import { usePhotoUploader, type PhotoControls } from "./use-photo-uploader";

// 一块照片的大小：手机上 64 点，宽一点 80 点。触屏上按钮放大到 32 点（见下面的 pointer-coarse），块也要跟着放大才放得下
const tileSizeClass = "size-16 pointer-coarse:size-20 sm:size-20";

// 照片上一小块半透明的深色底，压着图标，白字看得清
const overlayClass =
  "rounded-full bg-black/55 text-white/90 outline-none transition-colors hover:bg-black/75 focus-visible:ring-3 focus-visible:ring-white/70 disabled:opacity-40";

// 只有指到照片上、或者键盘走到它的按钮上时才出来的那几个（移除、挪动）。触屏上没有“指到”，一直在
const revealClass =
  "opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100";

interface PhotoUploaderProps {
  photos: PhotoDraft[];
  // 哪一张是主图，对应 PhotoDraft 的 key
  coverKey: string | null;
  onChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (key: string | null) => void;
  // 这一组的名字，只给读屏软件用的：外面那一行的标签（Row）已经写了
  label: string;
  // 最多几张，不说就是一件藏品能放的那么多（见 flow.ts 的 MAX_PHOTOS）。传 1 就是只要一张，再选图会替换掉原来的。
  max?: number;
}

/**
 * 照片那一条：能拍照、选图、把电脑上的图拖进来；每一块上能设主图、移除、前后挪。
 * 手机上虚线那一块点了直接调起后置摄像头，旁边多一个“相册”；电脑上点了打开选图的对话框。
 */
export function PhotoUploader({
  photos,
  coverKey,
  onChange,
  onCoverChange,
  label,
  max = MAX_PHOTOS,
}: PhotoUploaderProps) {
  const controls = usePhotoUploader({ photos, coverKey, onChange, onCoverChange, max });
  // ref 要先从 controls 里解构出来再用：直接写 controls.cameraRef，React 编译器认不出它是一个 ref
  const { touch, cameraRef, inputRef, onPick, draggingOver, setDraggingOver, onDropFiles } = controls;
  const room = photos.length < max;

  return (
    // 整一条都是放图的目标：把电脑上的图拖到这一条的任何地方都行。
    // 里面留的一圈和外边负的边距抵掉，第一块照片和别的控件左边对齐
    <div
      role="group"
      aria-label={label}
      onDragOver={(event) => {
        // 拦一下，不然松手时浏览器会直接打开这张图
        event.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={(event) => {
        // 从一块照片走到另一块上也会触发，只有真的离开这一条了才收起高亮
        const to = event.relatedTarget;
        if (!(to instanceof Node) || !event.currentTarget.contains(to)) setDraggingOver(false);
      }}
      onDrop={onDropFiles}
      className={cn(
        "-m-1.5 flex flex-wrap items-center gap-2 rounded-2xl p-1.5 transition-colors",
        draggingOver && "bg-ring/10",
      )}
    >
      <ul className="flex flex-wrap items-center gap-2">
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
        {room && <AddTile controls={controls} />}
      </ul>

      {/* 手机上虚线那一块调的是摄像头，这里再留一个从相册里选的 */}
      {touch && room && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-full px-3 py-2 text-[13px] text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          相册
        </button>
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
      <input
        ref={inputRef}
        type="file"
        accept={UPLOAD_ACCEPT}
        multiple={max > 1}
        className="sr-only"
        onChange={onPick}
      />
    </div>
  );
}

/** 加照片的那一块：虚线的方块。手机上点了调起后置摄像头，一次拍一张；电脑上打开选图的对话框。 */
function AddTile({ controls }: { controls: PhotoControls }) {
  const { touch } = controls;
  return (
    <li>
      <button
        type="button"
        aria-label={touch ? "拍照" : "添加照片"}
        title={touch ? undefined : "选图，或者把图片拖到这儿"}
        // 只留一张时（数字版的封面）新图会替换掉原来的，所以满了就不出这一块（见上面）
        onClick={() => (touch ? controls.cameraRef : controls.inputRef).current?.click()}
        className={cn(
          tileSizeClass,
          "flex shrink-0 items-center justify-center rounded-2xl border border-dashed border-border text-muted-foreground transition-[border-color,background-color,color,transform] hover:border-foreground/30 hover:bg-foreground/[0.03] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95",
        )}
      >
        {touch ? <CameraIcon className="size-5" /> : <ImagePlusIcon className="size-5" />}
      </button>
    </li>
  );
}

/** 照片的一格：图；左上角是主图的星，右上是移除，底下是向前移、向后移；能拖着和别的格子换位置。 */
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
  const isCover = photo.key === coverKey;
  return (
    <li
      draggable
      onDragStart={() => setDragKey(photo.key)}
      onDragEnd={() => setDragKey(null)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        // 拖到另一块照片上松手就是换到它的位置上。不再往外传：外面那一条会把它当成新拖进来的文件
        event.preventDefault();
        event.stopPropagation();
        dropOn(photo.key);
      }}
      className={cn(
        tileSizeClass,
        "motion-safe:rise-in group relative shrink-0 overflow-hidden rounded-2xl bg-foreground/[0.06]",
      )}
    >
      <img src={photo.previewUrl} alt={photo.name} className="size-full object-cover" draggable={false} />
      {photo.status === "uploading" && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
          <Loader2Icon className="size-5 animate-spin" />
        </span>
      )}
      {photo.status === "error" && (
        <span
          className="absolute inset-0 flex items-center justify-center bg-destructive/75 p-1 text-center text-xs leading-tight text-white"
          title={photo.error}
        >
          {photo.error}
        </span>
      )}

      {/* 主图的星一直在：哪一张是主图，一眼看得出。触屏上放大到够手指点 */}
      <button
        type="button"
        aria-label={isCover ? "这是主图" : `把 ${photo.name} 设为主图`}
        aria-pressed={isCover}
        disabled={photo.status !== "done"}
        onClick={() => onCoverChange(photo.key)}
        className={cn(
          overlayClass,
          "absolute top-1 left-1 p-1.5 pointer-coarse:p-2",
          isCover ? "bg-gold text-[#2b2014] hover:bg-gold" : "opacity-70 hover:opacity-100",
        )}
      >
        <StarIcon className={cn("size-3 pointer-coarse:size-4", isCover && "fill-current")} />
      </button>

      <button
        type="button"
        aria-label={`移除 ${photo.name}`}
        onClick={() => remove(photo.key)}
        className={cn(overlayClass, revealClass, "absolute top-1 right-1 p-1.5 pointer-coarse:p-2")}
      >
        <XIcon className="size-3 pointer-coarse:size-4" />
      </button>

      <span
        className={cn(
          revealClass,
          "absolute bottom-1 left-1/2 flex -translate-x-1/2 overflow-hidden rounded-full bg-black/55",
        )}
      >
        <button
          type="button"
          aria-label={`${photo.name} 向前移`}
          disabled={index === 0}
          onClick={() => move(photo.key, -1)}
          className="p-1 text-white/90 outline-none hover:text-white focus-visible:ring-3 focus-visible:ring-white/70 disabled:opacity-30 pointer-coarse:p-2"
        >
          <ChevronLeftIcon className="size-3 pointer-coarse:size-4" />
        </button>
        <button
          type="button"
          aria-label={`${photo.name} 向后移`}
          disabled={last}
          onClick={() => move(photo.key, 1)}
          className="p-1 text-white/90 outline-none hover:text-white focus-visible:ring-3 focus-visible:ring-white/70 disabled:opacity-30 pointer-coarse:p-2"
        >
          <ChevronRightIcon className="size-3 pointer-coarse:size-4" />
        </button>
      </span>
    </li>
  );
}
