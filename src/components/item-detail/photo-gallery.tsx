"use client";

import { useState, type CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon } from "lucide-react";
import { cn } from "cn";
import { frameSizes, imageAspect } from "@/lib/images/layout";
import { CoverImage, type CoverRef } from "@/components/shared/cover-image";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** 详情页要显示的一张图：藏品的一张照片，或者没有照片时用的封面（见 presentation.ts 的 galleryImages）。 */
export type GalleryPhoto = CoverRef;

interface PhotoGalleryProps {
  // 相册里从第一张起的图
  photos: GalleryPhoto[];
  title: string;
  // 没有图时那块占位的形状（宽高比，宽 ÷ 高），按类别来定，和列表里这个类别的栏位一个形状（见 layout.ts 的 slotRatioFor）。
  // 有图时画框按图自己的形状来，不用它
  slot: number;
  // 分享链接里的令牌。分享出去的公开页上要带，图片才取得到（见 src/lib/images/url.ts 的 mediaUrl）
  share?: string;
}

// 放大查看里压在图上的几个小按钮（上一张、下一张、关闭）和写着第几张的那一块：一层半透明的黑加虚化、一圈细线，压在什么图上都看得清。
// 字写死成浅色：底永远是深的，不能跟着主题走（浅色主题的字是深色的，压在这块深底上看不见）
const glassClass =
  "rounded-full bg-black/45 text-white ring-1 ring-white/15 backdrop-blur-md outline-none transition-colors hover:bg-black/70 focus-visible:ring-3 focus-visible:ring-white/60";
// 触屏上放大到 48 点，手指才点得中
const arrowClass = `absolute top-1/2 -translate-y-1/2 ${glassClass} p-2 disabled:opacity-30 pointer-coarse:p-3`;

/*
 * 画框跟着图自己的形状走（--a 是这张图的长宽比）：横的封面又宽又扁，竖的照片又窄又高，像给每一件各配了一个框。
 * 图自己多小都不管，照这样放大到贴满画框的一边。
 *
 * 画框里那张图的宽是 --w：这一栏能给的宽（减去两圈留白），和“这一块能给的高（减去两圈留白）× 图的形状”里面小的那个；高再按形状算。
 * 100cqw 是图片这一栏的宽度（外面有一层容器，见 item-body.tsx），--cap、--pad 来自放着画框的那一块（见下面的 stage）。
 */
const IMAGE_WIDTH =
  "min(calc(100cqw - 2 * var(--pad)), calc((var(--cap) - 2 * var(--pad)) * var(--a)))";
const frameStyle = (aspect: number) =>
  ({
    "--a": aspect,
    "--w": IMAGE_WIDTH,
    width: "calc(var(--w) + 2 * var(--pad))",
    height: "calc(var(--w) / var(--a) + 2 * var(--pad))",
  }) as CSSProperties;

/*
 * 放大查看铺满整个屏幕：深色主题那间屋子的颜色，实心的，页面完全看不见，圆角、细线都没有，四边只剩这张图。
 * 深浅两套主题都这样：看照片的地方不跟着主题走。进场只淡入，不再从中间放大（铺满屏幕的东西放大看着像晃了一下）。
 * 底色实心，弹窗自己那一层半透明的遮罩被盖在下面，看不见。
 */
const viewerClass =
  "top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 items-center justify-center gap-0 rounded-none bg-[oklch(0.14_0.012_55)] p-0 text-white shadow-none ring-0 inset-shadow-none sm:max-w-none data-open:zoom-in-100 data-closed:zoom-out-100";

// 像美术馆里衬着卡纸的画框：一圈留白（--pad），上沿一道亮边，底下一大片软影子
const frameLookClass =
  "relative flex items-center justify-center overflow-hidden rounded-3xl bg-card p-(--pad) shadow-[0_30px_70px_-42px_rgba(0,0,0,0.75)] ring-1 ring-border/80 inset-shadow-[0_1px_0_var(--rim)]";

/**
 * 放画框的那一块有多高（--tallest）：这一组图里最高的那个画框有多高，它就有多高，另外不超过屏幕能给的那一截（--cap）。
 * 高度定死了，翻看不同形状的照片时画框只是变宽变扁，下面的缩略图、手机上再往下的标题都不跟着跳；
 * 比最高的矮的画框在它里面上下居中。
 * 手机上 --cap 是屏幕高度的六成多，下面还看得见标题；电脑上 520 像素，屏高不够时取七成。
 */
const tallest = (aspects: number[]) =>
  `max(${aspects.map((aspect) => `calc(100cqw / ${aspect})`).join(", ")})`;
const stageClass = "[--pad:12px] [--cap:62dvh] flex items-center justify-center sm:[--pad:16px] lg:[--cap:min(520px,70dvh)]";

/**
 * 画框：有图时是一块点开能放大的按钮，没有图时是按类别的形状（slot）画的一块占位，正中是标题的第一个字。
 * 画框按图自己的形状做（见 frameStyle），图正好填满里面那一圈。
 */
function ArtFrame({
  photo,
  title,
  slot,
  share,
  onZoom,
}: {
  photo: GalleryPhoto | undefined;
  title: string;
  slot: number;
  share: string | undefined;
  onZoom: () => void;
}) {
  if (!photo) {
    return (
      <div data-slot="frame" style={frameStyle(slot)} className={frameLookClass}>
        {/* 和列表卡片上的占位一个样子（见 collection/item-card.tsx 的 Placeholder）：正中是首字，字下面一小段金线，像一张藏书票。
            只是给人看的：这一页的标题已经在上面写着了 */}
        <span
          aria-hidden="true"
          className="flex flex-col items-center gap-5 font-serif text-7xl leading-none text-muted-foreground/40 select-none"
        >
          {title.trim().charAt(0) || "？"}
          <span aria-hidden="true" className="h-px w-10 bg-gold/50" />
        </span>
      </div>
    );
  }
  const aspect = imageAspect(photo, slot);
  return (
    <button
      type="button"
      aria-label="放大查看"
      onClick={onZoom}
      data-slot="frame"
      style={frameStyle(aspect)}
      className={cn(
        frameLookClass,
        "group cursor-zoom-in outline-none transition-[box-shadow] duration-300 hover:ring-gold/40 hover:shadow-[0_36px_80px_-42px_rgba(0,0,0,0.85)] focus-visible:ring-3 focus-visible:ring-ring/50",
      )}
    >
      {/* 指上来时右上角浮出一小块“放大”，提示点一下能看大图。只是给人看的；触屏上没有“指上来”，
          也不一直画着：会盖住封面的一角，何况点一下图片看大图本来就是大家都熟的办法 */}
      <span
        aria-hidden="true"
        className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground ring-1 ring-foreground/[0.06] backdrop-blur-md opacity-0 transition-opacity duration-300 group-hover:opacity-100 pointer-coarse:hidden"
      >
        <ZoomInIcon className="size-3" />
        放大
      </span>
      {/* 画框就是按这张图的形状做的，图正好填满里面那一圈 */}
      <CoverImage
        image={photo}
        fit="responsive"
        sizes={frameSizes(aspect)}
        eager
        share={share}
        alt={title}
        className="h-full w-full rounded-2xl object-contain object-center shadow-[0_16px_36px_-16px_rgba(0,0,0,0.38)] ring-1 ring-black/[0.06] dark:ring-white/[0.08]"
      />
    </button>
  );
}

/** 下面的一排缩略图。点哪张，大图就换成哪张，同时打开放大查看。 */
function PhotoThumbnails({
  photos,
  current,
  share,
  onPick,
}: {
  photos: GalleryPhoto[];
  // 现在大图上是第几张
  current: number;
  share: string | undefined;
  onPick: (index: number) => void;
}) {
  return (
    <ul className="mx-auto flex max-w-full justify-center gap-2 overflow-x-auto pb-1" aria-label="全部照片">
      {photos.map((photo, position) => {
        const aspect = imageAspect(photo, 1);
        return (
          <li key={photo.id}>
            <button
              type="button"
              aria-label={`第 ${position + 1} 张`}
              aria-pressed={position === current}
              onClick={() => onPick(position)}
              className="flex aspect-square w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-foreground/[0.04] ring-1 ring-foreground/10 outline-none transition-[box-shadow,transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-foreground/[0.06] hover:shadow-md hover:shadow-black/15 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-0 active:scale-95 aria-pressed:ring-2 aria-pressed:ring-gold"
            >
              {/* 缩略图也显示整张，不裁成正方形：外面这一层按照片自己的形状，取格子里放得下的最大的一块 */}
              <span
                className="block"
                style={{ width: `min(100%, ${aspect * 100}%)`, aspectRatio: String(aspect) }}
              >
                <CoverImage
                  image={photo}
                  fit="responsive"
                  sizes="64px"
                  share={share}
                  className="h-full w-full rounded-lg object-contain object-center"
                />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 放大查看：铺满整个屏幕的一间深色的屋子（见 viewerClass），只留眼前这一张图，左右键能翻。
 * 几张以上才有上一张、下一张和“第几张”。取的是最好的一档。
 */
function PhotoViewer({
  open,
  onOpenChange,
  photo,
  title,
  position,
  count,
  share,
  onStep,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photo: GalleryPhoto | undefined;
  title: string;
  // 现在是第几张（从 0 数起），一共几张
  position: number;
  count: number;
  share: string | undefined;
  onStep: (offset: number) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={viewerClass}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") onStep(-1);
          if (event.key === "ArrowRight") onStep(1);
        }}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {/* 尽量放满这一屏：高度占屏幕的八成八，宽度不够时整张缩到放得下 */}
        {photo && (
          <CoverImage
            image={photo}
            fit="full"
            share={share}
            alt={`${title} 第 ${position + 1} 张`}
            className="mx-auto h-[88dvh] w-full object-contain object-center"
          />
        )}
        {count > 1 && (
          <>
            <button
              type="button"
              aria-label="上一张"
              onClick={() => onStep(-1)}
              className={`${arrowClass} left-3`}
            >
              <ChevronLeftIcon className="size-6" />
            </button>
            <button
              type="button"
              aria-label="下一张"
              onClick={() => onStep(1)}
              className={`${arrowClass} right-3`}
            >
              <ChevronRightIcon className="size-6" />
            </button>
            <span
              className={`absolute bottom-3 left-1/2 -translate-x-1/2 ${glassClass} px-3 py-1 text-sm tabular-nums`}
            >
              {position + 1} / {count}
            </span>
          </>
        )}
        <button
          type="button"
          aria-label="关闭"
          onClick={() => onOpenChange(false)}
          className={`absolute top-4 right-4 ${glassClass} p-2 pointer-coarse:p-3`}
        >
          <XIcon className="size-5" />
        </button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 详情页的照片：一张大图，下面一排缩略图。点开大图可以一张张翻着看。
 */
export function PhotoGallery({ photos: shown, title, slot, share }: PhotoGalleryProps) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);

  // 换了藏品之后回到第一张。这是 React 文档里推荐的“根据上一次渲染的结果调整状态”的写法。
  const ids = shown.map((photo) => photo.id).join(",");
  const [shownIds, setShownIds] = useState(ids);
  if (ids !== shownIds) {
    setShownIds(ids);
    setIndex(0);
  }

  const current = shown[index] ?? shown[0];
  const step = (offset: number) =>
    setIndex((previous) => (previous + offset + shown.length) % shown.length);
  // 每张图各自的形状，放着画框的那一块按最高的那个定高。一张图都没有时按类别的形状画一块占位
  const aspects = shown.length > 0 ? shown.map((photo) => imageAspect(photo, slot)) : [slot];

  return (
    // 这一栏跟着外面的那一列撑到一样高，电脑上画框吸顶时才有上下移动的余地
    <div className="flex min-w-0 flex-1 flex-col">
      {/* 电脑上吸顶：资料比图长的时候，往下读资料，图还在眼前。缩略图跟着一起，不会被画框盖住 */}
      <div className="flex flex-col gap-3 lg:sticky lg:top-24">
        <div
          data-slot="stage"
          className={stageClass}
          style={
            {
              "--tallest": tallest(aspects),
              height: "min(var(--cap), var(--tallest))",
            } as CSSProperties
          }
        >
          <ArtFrame photo={current} title={title} slot={slot} share={share} onZoom={() => setOpen(true)} />
        </div>
        {shown.length > 1 && (
          <PhotoThumbnails
            photos={shown}
            current={index}
            share={share}
            onPick={(position) => {
              setIndex(position);
              setOpen(true);
            }}
          />
        )}
      </div>

      <PhotoViewer
        open={open}
        onOpenChange={setOpen}
        photo={current}
        title={title}
        position={index}
        count={shown.length}
        share={share}
        onStep={step}
      />
    </div>
  );
}
