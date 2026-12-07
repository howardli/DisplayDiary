"use client";

// 表单里的“照片”一组。数字版没有实物照片，传的图是版本的封面；选了带封面的现成版本时，自己的照片先收着。
import { CameraIcon } from "lucide-react";
import { mediaUrl } from "@/lib/images/url";
import type { TemplateDef } from "@/lib/templates/definition";
import { AddPhotosPrompt, Section } from "@/components/item-form/form-bits";
import type { FormLayout } from "@/components/item-form/form-layout";
import type { FormState } from "@/components/item-form/form-state";
import type { PhotoDraft } from "./photo-draft";
import { PhotoUploader } from "./photo-uploader";

export function PhotoSection({
  template,
  layout,
  form,
  coverKnown,
  photosFirst,
  showPhotos,
  onShowPhotos,
  onPhotosChange,
  onCoverChange,
  onEditionCoverChange,
}: {
  template: TemplateDef;
  layout: FormLayout;
  form: FormState;
  // 现成的东西带着封面时，自己的照片先收着
  coverKnown: boolean;
  // 拍照进来的，照片放在最上面
  photosFirst: boolean;
  showPhotos: boolean;
  onShowPhotos: () => void;
  onPhotosChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (coverKey: string | null) => void;
  onEditionCoverChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
}) {
  const { digital } = layout;
    return (
      template.hasEdition && digital && form.editionSource === "catalog" ? (
        // 公共目录里的版本的封面不能换，只能看
        form.editionCover?.mediaId && (
          <Section key="photos" title="封面">
            <img
              src={mediaUrl(form.editionCover.mediaId, "medium")}
              alt="版本封面"
              className="h-56 w-auto rounded-2xl object-contain"
            />
            <p className="text-xs text-muted-foreground">
              这是公共目录里的版本封面，不能在这里换。
            </p>
          </Section>
        )
      ) : template.hasEdition && digital ? (
        <Section key="photos" title="封面">
          <PhotoUploader
            label="版本封面"
            hideLabel
            hint="数字版没有实物照片，这张图会显示在网格里。同一个版本的其他藏品也用它。"
            max={1}
            photos={form.editionCover ? [form.editionCover] : []}
            coverKey={form.editionCover?.key ?? null}
            onChange={onEditionCoverChange}
            onCoverChange={() => {}}
          />
        </Section>
      ) : coverKnown && !photosFirst && !showPhotos ? (
        <Section key="photos" title="照片">
          <AddPhotosPrompt onClick={onShowPhotos}>
            <CameraIcon className="mb-1 size-6 text-muted-foreground/70" />
            <span>已经有封面了，要加自己的照片吗？</span>
            <span className="text-xs">拍下你手里的这一份，之后随时能补</span>
          </AddPhotosPrompt>
        </Section>
      ) : (
        <Section key="photos" title="照片">
          <PhotoUploader
            label="照片"
            hideLabel
            hint="可以拍很多角度。第一张是主图，之后可以换。支持 JPG、PNG、WebP，HEIC 可以直接拖进来。"
            photos={form.photos}
            coverKey={form.coverKey}
            onChange={onPhotosChange}
            onCoverChange={onCoverChange}
          />
        </Section>
    )
  );
}
