"use client";

// 录入表单的三个独立区块装配：类别行、作品/版本区、照片区。
// 从 item-form.tsx 拆出来，让 item-form.tsx 只管页面顺序编排，减少并行修改时的冲突面。
import { categoryChangeError } from "@/lib/categories/model";
import { isBuiltInTemplate } from "@/lib/templates/built-in";
import { CategoryPicker } from "@/components/item-form/category/category-picker";
import { PhotoSection } from "@/components/item-form/photo/photo-section";
import type { FormInitial } from "./form-state";
import { IdentityBlock } from "./identity-block";
import type { ItemFormUi } from "./use-item-form";
import { VersionChoice, VersionLine, WorkCard } from "./work-block";

/** 类别。作品定下来了就不出：那时的类别由选中的作品决定。 */
export function CategoryRow({ ui }: { ui: ItemFormUi }) {
  const { form, layout, template } = ui;
  return (
    <CategoryPicker
      // 编辑的时候不用说怎么走：类别在那儿只是让人看见它是哪一类
      hint={
        layout.editing
          ? undefined
          : layout.free
            ? "没有合适的类别也没关系，直接起个名字就行"
            : isBuiltInTemplate(template.id)
              ? "目录里有的，打名字就能选上，资料都是现成的"
              : "下面先填它是什么，录过的可以直接选"
      }
      categories={ui.list}
      templates={ui.templateList}
      onCategoriesChange={ui.setList}
      onTemplatesChange={ui.setTemplateList}
      value={layout.free ? null : form.category}
      onChange={ui.changeCategory}
      // 编辑时，记了作品和版本的标品只能换成字段相同的类别
      blocked={
        layout.editing
          ? (target) => categoryChangeError(ui.selected, target, Boolean(form.editionId))
          : undefined
      }
    />
  );
}

/** 这是什么：作品还没定时是标题（带联想），定了以后是作品卡；挑版本的那一步下面是版本的卡片。 */
export function WorkSection({ ui, initial }: { ui: ItemFormUi; initial: FormInitial }) {
  const { form, template, layout } = ui;
  // 编辑一件挂着作品和版本的也画成作品卡：这样东西是什么、是哪个版本，一眼看得出
  const card = layout.identified || (layout.editing && form.workId !== undefined);
  if (!card) {
    return (
      <IdentityBlock
        form={form}
        template={template}
        layout={layout}
        searchLink={ui.searchLink}
        changeTitle={ui.changeTitle}
        createNew={ui.createNew}
        pickEdition={ui.pickEdition}
        pickWork={ui.pickWork}
      />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <WorkCard
        template={template}
        form={form}
        layout={layout}
        searchLink={ui.searchLink}
        changeTitle={ui.changeTitle}
      >
        {/* 版本层没有要填的东西的模板（手办这类）没有版本这一说，不出这一行 */}
        {layout.editionStep && (
          <VersionLine
            template={template}
            form={form}
            layout={layout}
            onPickAnother={ui.pickAnother}
            onSwap={ui.swapVersion}
          />
        )}
      </WorkCard>
      {/* 挑版本的那一步：换了作品就重新挂载，卡片的加载状态从头来 */}
      <VersionChoice
        form={form}
        template={template}
        initial={initial}
        layout={layout}
        newVersion={ui.newVersion}
        repoint={ui.repoint}
        pickEdition={ui.pickEdition}
        keepVersion={ui.keepVersion}
      />
    </div>
  );
}

/** 照片那一条。已经拍了照片，或者就是来拍照的，放在最上面（photosFirst）。 */
export function Photos({ ui }: { ui: ItemFormUi }) {
  const { form, template, layout } = ui;
  return (
    <PhotoSection
      template={template}
      layout={layout}
      form={form}
      onPhotosChange={ui.setPhotos}
      onCoverChange={ui.setCoverKey}
      onEditionCoverChange={ui.setEditionCover}
    />
  );
}
