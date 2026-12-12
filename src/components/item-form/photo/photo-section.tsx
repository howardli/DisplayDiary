"use client";

// 表单里的照片那一条。实体拍实物，数字版也可自行上传封面或截图（不传时沿用目录/版本封面），统一存放在这件藏品自己身上。
import { Row } from "@/components/item-form/form-bits";
import type { FormLayout } from "@/components/item-form/form-layout";
import type { FormState } from "@/components/item-form/form-state";
import type { PhotoDraft } from "./photo-draft";
import { PhotoUploader } from "./photo-uploader";

export function PhotoSection({
  layout,
  form,
  onPhotosChange,
  onCoverChange,
}: {
  layout: FormLayout;
  form: FormState;
  onPhotosChange: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  onCoverChange: (coverKey: string | null) => void;
}) {
  const label = layout.digital ? "图片" : "照片";
  return (
    <Row
      label={label}
      render={() => (
        <PhotoUploader
          label={label}
          photos={form.photos}
          coverKey={form.coverKey}
          onChange={onPhotosChange}
          onCoverChange={onCoverChange}
        />
      )}
    />
  );
}
