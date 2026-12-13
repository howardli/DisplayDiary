"use client";

import { useState, type CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon } from "lucide-react";
import { fitContainClass, frameSizes } from "@/lib/images/layout";
import { CoverImage, type CoverRef } from "@/components/shared/cover-image";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** 详情页要显示的一张图：藏品的一张照片，或者没有照片时用的封面（见 presentation.ts 的 galleryImages）。 */
export type GalleryPhoto = CoverRef;

interface PhotoGalleryProps {
  // 相册里从第一张起的图
  photos: GalleryPhoto[];
  title: string;
  // 画框的形状（宽高比，宽 ÷ 高），按类别来定，和列表里这个类别的栏位一个形状（见 layout.ts 的 slotRatioFor）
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

/**
 * 画框：固定大小，形状按类别来定（--slot）。图片在里面按比例缩放，贴着长边或者宽边尽量填满，不拉伸、不裁切。
 * 手机上占满一栏的宽度，高度不超过屏幕的六成，下面还看得见标题；
 * 电脑上高度固定（520 像素，屏高不够时取七成），在图片这一栏里居中。
 */
// 像美术馆里衬着卡纸的画框：一圈留白（p），上沿一道亮边，底下一大片软影子。指上去时框的细线变成金色
const frameClass =
  "relative mx-auto flex items-center justify-center w-[min(100cqw,calc(62dvh*var(--slot)))] max-w-full aspect-(--slot) overflow-hidden rounded-3xl bg-card p-3 sm:p-4 shadow-[0_30px_70px_-42px_rgba(0,0,0,0.75)] ring-1 ring-border/80 inset-shadow-[0_1px_0_var(--rim)] lg:aspect-auto lg:h-[min(520px,70dvh)] lg:w-[calc(min(520px,70dvh)*var(--slot))]";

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
  const style = { "--slot": slot } as CSSProperties;

  if (!current) {
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={frameClass} style={style}>
          <span className="absolute inset-0 flex items-center justify-center font-serif text-6xl text-muted-foreground/40 select-none">
            {title.trim().charAt(0) || "？"}
          </span>
        </div>
      </div>
    );
  }

  return (
    // 这一栏跟着外面的那一列撑到一样高，电脑上画框吸顶时才有上下移动的余地
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <button
        type="button"
        aria-label="放大查看"
        onClick={() => setOpen(true)}
        style={style}
        className={`${frameClass} group cursor-zoom-in outline-none transition-[box-shadow] duration-300 hover:ring-gold/40 hover:shadow-[0_36px_80px_-42px_rgba(0,0,0,0.85)] focus-visible:ring-3 focus-visible:ring-ring/50 lg:sticky lg:top-24`}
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
        {/* 整张居中放进去：图片比画框瘦就贴着上下两边，比画框胖就贴着左右两边。圆角与阴影贴在图片本身轮廓上 */}
        <CoverImage
          image={current}
          fit="responsive"
          sizes={frameSizes(slot)}
          eager
          share={share}
          alt={title}
          className={`${fitContainClass(current, slot)} rounded-2xl shadow-[0_16px_36px_-16px_rgba(0,0,0,0.38)] ring-1 ring-black/[0.06] dark:ring-white/[0.08]`}
        />
      </button>

      {shown.length > 1 && (
        <ul className="mx-auto flex max-w-full justify-center gap-2 overflow-x-auto pb-1" aria-label="全部照片">
          {shown.map((photo, position) => (
            <li key={photo.id}>
              <button
                type="button"
                aria-label={`第 ${position + 1} 张`}
                aria-pressed={position === index}
                onClick={() => {
                  setIndex(position);
                  setOpen(true);
                }}
                className="flex aspect-square w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-foreground/[0.04] p-1 ring-1 ring-foreground/10 outline-none transition-[box-shadow,transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-foreground/[0.06] hover:shadow-md hover:shadow-black/15 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-0 active:scale-95 aria-pressed:ring-2 aria-pressed:ring-gold"
              >
                {/* 缩略图也显示整张并居中，不裁成正方形 */}
                <CoverImage
                  image={photo}
                  fit="responsive"
                  sizes="64px"
                  share={share}
                  className={`${fitContainClass(photo, 1)} rounded-lg`}
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          // 弹窗自带的那圈细线和亮边在这里不要：这一块本来就是压在图外面的深色边
          className="max-w-[min(96vw,1600px)] rounded-3xl bg-[oklch(0.14_0.012_55/0.97)] p-2 text-[oklch(0.95_0.01_80)] ring-0 inset-shadow-none sm:max-w-[min(96vw,1600px)]"
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            if (event.key === "ArrowRight") step(1);
          }}
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          {/* 尽量放满这一屏：高度占屏幕的八成八，宽度不够时整张缩到放得下。取的是最好的一档 */}
          <CoverImage
            image={current}
            fit="full"
            share={share}
            alt={`${title} 第 ${index + 1} 张`}
            className="mx-auto h-[88dvh] w-full object-contain object-center"
          />
          {shown.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一张"
                onClick={() => step(-1)}
                className={`${arrowClass} left-3`}
              >
                <ChevronLeftIcon className="size-6" />
              </button>
              <button
                type="button"
                aria-label="下一张"
                onClick={() => step(1)}
                className={`${arrowClass} right-3`}
              >
                <ChevronRightIcon className="size-6" />
              </button>
              <span className={`absolute bottom-3 left-1/2 -translate-x-1/2 ${glassClass} px-3 py-1 text-sm tabular-nums`}>
                {index + 1} / {shown.length}
              </span>
            </>
          )}
          <button
            type="button"
            aria-label="关闭"
            onClick={() => setOpen(false)}
            className={`absolute top-4 right-4 ${glassClass} p-2 pointer-coarse:p-3`}
          >
            <XIcon className="size-5" />
          </button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
