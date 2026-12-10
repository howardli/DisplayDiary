"use client";

// 表单里的照片那一条。数字版没有实物照片，传的图是版本的封面；公共目录里的版本的封面不能换，表单里就不出这一条。
import type { TemplateDef } from "@/lib/templates/definition";
import { Row } from "@/components/item-form/form-bits";
import type { FormLayout } from "@/components/item-form/form-layout";
import type { FormState } from "@/components/item-form/form-state";
import type { PhotoDraft } from "./photo-draft";
import { PhotoUploader } from "./photo-uploader";

export function PhotoSection({
  template,
  layout,
  form,
  onPhotosChange,
  onCoverChange,
  onEditionCoverChange,
}: {
  template: TemplateDef;
  layout: FormLayout;
  form: FormState;
  onPhotosChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (coverKey: string | null) => void;
  onEditionCoverChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
}) {
  const { digital } = layout;

  // 数字版：传的图是版本的封面，只有一张。公共目录里的版本的封面不能换，作品卡上已经是它，这里就不用再出
  if (template.hasEdition && digital) {
    if (form.editionSource === "catalog") return null;
    return (
      <Row
        label="封面"
        render={() => (
          <PhotoUploader
            label="版本封面"
            photos={form.editionCover ? [form.editionCover] : []}
            coverKey={form.editionCover?.key ?? null}
            max={1}
            onChange={onEditionCoverChange}
            onCoverChange={() => {}}
          />
        )}
      />
    );
  }

  // 实体：你手里这一份的照片。从目录里选中的带着封面时也照样能加：拍下自己这一份，之后随时能补
  return (
    <Row
      label="照片"
      render={() => (
        <PhotoUploader
          label="照片"
          photos={form.photos}
          coverKey={form.coverKey}
          onChange={onPhotosChange}
          onCoverChange={onCoverChange}
        />
      )}
    />
  );
}
