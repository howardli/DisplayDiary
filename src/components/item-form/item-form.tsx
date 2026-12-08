"use client";

// 录入和编辑藏品共用的表单。只管把各部分拼起来：
// 状态和操作在 use-item-form.ts，操作之后表单怎么变在 form-transitions.ts，表单上出什么在 form-layout.ts；
// 各部分在 work-block.tsx、identity-block.tsx、surface-fields.tsx、photo-section.tsx、details-section.tsx、form-footer.tsx。
import type { ReactNode } from "react";
import { categoryChangeError, type CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import type { FormEntry } from "@/lib/add/flow";
import { buildPayload, type FormInitial, type FormNotice } from "./form-state";
import { CategoryPicker } from "@/components/item-form/category/category-picker";
import { DetailsBody, DetailsSection } from "./details-section";
import { detailLabels, filledDetails } from "./form-layout";
import { NoticeLine, Section } from "./form-bits";
import { FormAlert, SaveBar } from "./form-footer";
import { FormatField } from "./format-field";
import { IdentityBlock } from "./identity-block";
import { PhotoSection } from "@/components/item-form/photo/photo-section";
import { NotesField, SurfaceFields } from "./surface-fields";
import { VersionChoice, WorkCard } from "./work-block";
import { useItemForm, useWhenFirstTrue, type ItemFormAction, type ItemFormUi } from "./use-item-form";

interface ItemFormProps {
  action: ItemFormAction;
  initial: FormInitial;
  cancelHref: string;
  // 这个空间里的盒子。每件藏品都要放在一个盒子里
  areas: { id: string; name: string }[];
  // 这个空间能用的类别，连藏起来的也在里面
  categories: CategoryInfo[];
  // 这个空间能用的模板，连同这个空间在它上面自己加的字段
  templates: TemplateInfo[];
  // 正在用的标签，用得多的在前
  usedTags: string[];
  // 编辑时，有几个藏品共用这个版本
  sharedEditionCount?: number;
  // 从哪个入口进来的。拍照进来的，照片放在最上面、一进来就能拍
  entry?: FormEntry;
  // “保存并再来一个”回到哪里。不给就没有这个按钮
  continueHref?: string;
  continueLabel?: string;
  // 表单顶上的一句提示，比如贴的豆瓣链接刚刚收录进了目录
  notice?: FormNotice;
}

/**
 * 录入和编辑藏品共用的表单。
 * 选了标品的类别就有作品和版本两层；不选就是自由添加，只要起个名字。
 * 形态决定藏品层有哪些字段、收不收照片。
 *
 * 怎么排看是从哪儿进来的：
 * - 拍照进来的，照片在最上面，一进来就能接着拍；
 * - 搜到了现成的东西，最上面是一张作品卡，目录里有的信息不用再填，照片先收着；
 * - 手动来填的，从类别开始。
 *
 * 表单上出的字段只有两种：每个模板都有的默认字段（名字、入手日期、备注……），和模板里定义的字段，模板里有什么就出什么。
 * 自带的书籍、唱片、游戏，作品和版本上没有一个必填的：必须写的只有名字，其余想填再填；
 * 价格、新旧、放在哪儿这些你手里这一份的事，写在备注里。
 * 作品和版本是从目录里或者录过的里面选中的时，同样的字段带着值出现，只能看不能改；自己录的可以填、可以改。
 * 自带的书籍、唱片、游戏一开头只出标题（带联想），先从公共目录里找，搜到点一下选上；目录里没有的、不想从目录里选的，
 * 点联想底下的“新建”自己填，用的还是这个模板的字段（见 form-layout.ts 的 pickFirst）。没选中也没点“新建”时不能保存。
 * 形态跟着明面上有没有别的要填走：有，它就摆在明面上；没有（自带的模板就是这样），它收进“更多信息”，默认实体。
 * 失去日期也是默认字段，但录的时候东西刚到手，谈不上失去，所以只在编辑时出现在入手日期旁边。
 * 其余的（自建模板里选填的字段、形态、选中的作品和版本带出来的资料、关联作品、盒子、标签）都收在“更多信息”里，
 * 一开始里面就有内容的（编辑一件录好的藏品、选中了带着资料的作品）、或者里面有填错的时候，它自己会摊开。
 */
export function ItemForm({
  action,
  initial,
  cancelHref,
  areas,
  categories,
  templates,
  usedTags,
  sharedEditionCount = 0,
  entry = "manual",
  continueHref,
  continueLabel = "保存并再来一个",
  notice,
}: ItemFormProps) {
  const ui = useItemForm(action, initial, categories, templates);
  const { form, template, layout, result, pending, formAction } = ui;
  const { editing, choosing, formatInDetails, formatLocked } = layout;

  // “更多信息”会摊开一次的三种情况。之后收不收由人决定，入口上会写着原因
  // 里面一出错就摊开一次：不然保存按钮是灰的，却看不见是哪里的问题
  useWhenFirstTrue(ui.errorInside, ui.openDetails);
  // 在表单里选中了带着资料的作品或版本：带出来的字段在“更多信息”里，也摊开一次让人看见
  useWhenFirstTrue(layout.locked.work.length + layout.locked.edition.length > 0, ui.openDetails);
  // 开始自己填版本、而有能照着填的版本时也摊开一次：“照着哪一个填”的选项在里面
  useWhenFirstTrue(layout.withBases, ui.openDetails);

  // 已经拍了照片，或者就是来拍照的：照片放在最上面。进表单时就定下来，不会因为后来加了照片忽然挪位置
  const photosFirst = entry === "photo" || initial.photos.length > 0;
  // 形态的输入框：摆在明面上还是收在“更多信息”里由 layout 说（formatOnSurface / formatInDetails），两边用的是同一个
  const formatField = (
    <FormatField template={template} layout={layout} form={form} error={ui.errorFor("edition.format")} chooseFormat={ui.chooseFormat} />
  );

  return (
    <form
      action={formAction}
      onSubmit={ui.markSubmitted}
      className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-32"
    >
      {/* 表单的全部内容以 JSON 的形式放在这一个字段里提交 */}
      <input type="hidden" name="payload" value={JSON.stringify(buildPayload(form, template))} />
      {continueHref && <input type="hidden" name="continue" value={continueHref} />}

      {notice && <NoticeLine notice={notice} />}

      {/* 每一组都有自己的 key：照片在哪个入口进来时放的位置不一样，只按先后对的话别组会被当成同一组复用 */}
      {photosFirst && <Photos ui={ui} photosFirst />}

      {!layout.identified && <CategorySection ui={ui} />}

      <WorkSection ui={ui} initial={initial} />

      {!choosing && (
        <SurfaceFields
          form={form}
          layout={layout}
          formatField={formatField}
          errorFor={ui.errorFor}
          setLayer={ui.setLayer}
          setCommon={ui.setCommon}
        />
      )}

      {!photosFirst && !choosing && <Photos ui={ui} photosFirst={false} />}

      {!choosing && <NotesField form={form} errorFor={ui.errorFor} setCommon={ui.setCommon} />}

      {/* 选填的都收在这里：入口上用一行小字说说里面有什么，免得要先点开才知道 */}
      {!choosing && (
        <DetailsSection
          open={ui.detailsOpen}
          onToggle={ui.setDetailsOpen}
          labels={detailLabels(layout.inDetails, layout.editsRelations, formatInDetails)}
          errorInside={ui.errorInside}
          // 带出来的形态收在这里时也是一格只能看的值，一起算进去
          filled={filledDetails(form, layout.inDetails) + (formatLocked && formatInDetails ? 1 : 0)}
        >
          <MoreDetails ui={ui} areas={areas} usedTags={usedTags} sharedEditionCount={sharedEditionCount} formatField={formatField} />
        </DetailsSection>
      )}

      {result.error && (
        <FormAlert error={result.error} sessionExpired={result.error.includes("登录状态已过期")} />
      )}

      <SaveBar
        choosing={choosing}
        pickFirst={layout.pickFirst}
        uploading={form.photos.some((photo) => photo.status === "uploading")}
        hasFieldErrors={Object.keys(result.fieldErrors ?? {}).length > 0}
        continueHref={continueHref}
        continueLabel={continueLabel}
        editing={editing}
        pending={pending}
        cancelHref={cancelHref}
      />
    </form>
  );
}

/** 类别那一组。作品定下来了就不出：那时的类别由选中的作品决定。 */
function CategorySection({ ui }: { ui: ItemFormUi }) {
  const { form, layout } = ui;
  return (
    <Section key="category" title="类别">
      <CategoryPicker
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
    </Section>
  );
}

/** 名称或版本那一组：作品还没定时是标题（带联想），定了以后是作品卡和版本那一步。 */
function WorkSection({ ui, initial }: { ui: ItemFormUi; initial: FormInitial }) {
  const { form, template, layout } = ui;
  return (
    <Section key="work" title={template.hasEdition ? "版本" : "名称"}>
      {layout.identified ? (
        <>
          <WorkCard template={template} form={form} layout={layout} searchLink={ui.searchLink} />
          {/* 挑版本的那一步：换了作品就重新挂载，卡片的加载状态从头来；编辑时挑的是要换过去的版本 */}
          <VersionChoice
            form={form}
            template={template}
            initial={initial}
            layout={layout}
            pickAnother={ui.pickAnother}
            newVersion={ui.newVersion}
            repoint={ui.repoint}
            pickEdition={ui.pickEdition}
            keepVersion={ui.keepVersion}
          />
        </>
      ) : (
        <IdentityBlock
          form={form}
          template={template}
          layout={layout}
          searchLink={ui.searchLink}
          changeTitle={ui.changeTitle}
          createNew={ui.createNew}
          pickEdition={ui.pickEdition}
          pickWork={ui.pickWork}
          swapVersion={ui.swapVersion}
        />
      )}
    </Section>
  );
}

/** “更多信息”里面的内容：基本信息、版本、藏品、盒子和标签。 */
function MoreDetails({
  ui,
  areas,
  usedTags,
  sharedEditionCount,
  formatField,
}: {
  ui: ItemFormUi;
  areas: { id: string; name: string }[];
  usedTags: string[];
  sharedEditionCount: number;
  formatField: ReactNode;
}) {
  const { form, template, layout } = ui;
  return (
    <DetailsBody
      form={form}
      template={template}
      layout={layout}
      sharedEditionCount={sharedEditionCount}
      areas={areas}
      usedTags={usedTags}
      errorFor={ui.errorFor}
      formatField={formatField}
      set={ui.set}
      setLayer={ui.setLayer}
      chooseBase={ui.chooseBase}
    />
  );
}

/** 照片那一组。已经拍了照片，或者就是来拍照的，照片放在最上面（photosFirst）。 */
function Photos({ ui, photosFirst }: { ui: ItemFormUi; photosFirst: boolean }) {
  const { form, template, layout } = ui;
  return (
    <PhotoSection
      template={template}
      layout={layout}
      form={form}
      // 现成的东西带着封面时，自己的照片先收着
      coverKnown={layout.identified && form.coverMediaId !== null}
      photosFirst={photosFirst}
      showPhotos={ui.showPhotos}
      onShowPhotos={() => ui.setShowPhotos(true)}
      onPhotosChange={ui.setPhotos}
      onCoverChange={ui.setCoverKey}
      onEditionCoverChange={ui.setEditionCover}
    />
  );
}
