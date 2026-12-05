"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CameraIcon, Loader2Icon, ScanBarcodeIcon, SquarePenIcon } from "lucide-react";
import { cn } from "cn";
import { photoParam } from "@/lib/add/flow";
import { newItemsHref, scanHref } from "@/lib/areas/links";
import { UPLOAD_ACCEPT } from "@/lib/images/config";
import { TitlePicker } from "@/components/item-form/title-picker";
import { uploadPhoto } from "@/components/item-form/upload";

// 入口的一块：左边一个圆的图标，右边名字和一句说明
const tileClass =
  "flex items-center gap-4 rounded-3xl border border-border bg-foreground/[0.03] px-5 py-4 text-left outline-none transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-foreground/[0.05] focus-visible:ring-3 focus-visible:ring-ring/50";

const tileIconClass =
  "flex size-11 shrink-0 items-center justify-center rounded-full bg-background text-muted-foreground transition-colors group-hover:text-foreground";

interface AddHubProps {
  // 在哪个盒子里添加：进去的每条路都带着它，新录的藏品放进这个盒子
  box: { id: string; name: string };
  // 从表单过来时输了一半的名字，先放在搜索框里
  initialQuery: string;
  // 从表单过来时已经拍好的照片，三条路都会带着走
  photoIds: string[];
}

/**
 * 在盒子里添加藏品的起点。最上面是搜索：目录里的和录过的一起找，跨着所有类别；
 * 贴一个豆瓣的书或唱片的条目链接，就现场把它收进目录、进表单。
 * 下面三个入口：扫码、拍照、手动填写。每条路都带着盒子走。
 */
export function AddHub({ box, initialQuery, photoIds }: AddHubProps) {
  const router = useRouter();
  const [keyword, setKeyword] = useState(initialQuery);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const photos = photoParam(photoIds);
  // 选了现成的版本或作品，带着照片进表单
  const toForm = (params: Record<string, string | undefined>) =>
    router.push(newItemsHref(box.id, { entry: "search", photos, ...params }));

  // 拍完先传上去，再带着照片的编号进表单。照片在服务器上，刷新或者后退都不会丢
  const takePhoto = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const { id } = await uploadPhoto(file);
      router.push(
        newItemsHref(box.id, { entry: "photo", photos: photos ? `${photos},${id}` : id }),
      );
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "上传失败");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {photoIds.length > 0 && (
        <p className="text-xs text-muted-foreground">
          带着 {photoIds.length} 张已经拍好的照片，选哪条路都会跟着走。
        </p>
      )}

      <TitlePicker
        value={keyword}
        autoFocusOnDesktop
        onChange={setKeyword}
        onCreateNew={(text) => toForm({ q: text })}
        onPickEdition={(edition) => toForm({ edition: edition.editionId })}
        onPickWork={(work) => toForm({ work: work.workId })}
        // 贴的豆瓣链接收录好了就直接进表单，和扫到了一样。这次才收进目录的，表单顶上说一声
        onImported={(edition, fresh) =>
          toForm({
            edition: edition.editionId,
            imported: fresh ? (edition.coverMediaId ? "ok" : "nocover") : undefined,
          })
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Link href={scanHref(box.id, { photos })} className={cn(tileClass, "group")}>
          <span className={tileIconClass}>
            <ScanBarcodeIcon className="size-5" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">扫码</span>
            <span className="text-xs leading-relaxed text-muted-foreground">
              书的封底、唱片的背面，对准就认
            </span>
          </span>
        </Link>

        <button type="button" onClick={() => cameraRef.current?.click()} className={cn(tileClass, "group")}>
          <span className={tileIconClass}>
            {uploading ? <Loader2Icon className="size-5 animate-spin" /> : <CameraIcon className="size-5" />}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">{uploading ? "正在上传…" : "拍照"}</span>
            <span className="text-xs leading-relaxed text-muted-foreground">
              先拍下来，是什么待会儿再说
            </span>
          </span>
          {/* 手机上直接调起后置摄像头 */}
          <input
            ref={cameraRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // 清空，这样连续拍同一张也会触发
              event.target.value = "";
              if (file) void takePhoto(file);
            }}
          />
        </button>

        <Link href={newItemsHref(box.id, { photos })} className={cn(tileClass, "group")}>
          <span className={tileIconClass}>
            <SquarePenIcon className="size-5" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">手动填写</span>
            <span className="text-xs leading-relaxed text-muted-foreground">从一张空表单开始</span>
          </span>
        </Link>
      </div>

      {uploadError && <p className="text-sm text-destructive">{uploadError}</p>}
    </div>
  );
}
