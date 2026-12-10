"use client";

// 录入和编辑藏品共用的表单。只管把各部分拼起来：
// 状态和操作在 use-item-form.ts，操作之后表单怎么变在 form-transitions.ts，表单上出什么在 form-layout.ts；
// 各部分在 identity-block.tsx、work-block.tsx、surface-fields.tsx、photo/photo-section.tsx、details-section.tsx、form-footer.tsx。
import { categoryChangeError, type CategoryInfo } from "@/lib/categories/model";
import { isBuiltInTemplate } from "@/lib/templates/built-in";
import type { TemplateInfo } from "@/lib/templates/model";
import type { FormEntry } from "@/lib/add/flow";
import { buildPayload, type FormInitial, type FormNotice } from "./form-state";
import { CategoryPicker } from "@/components/item-form/category/category-picker";
import { DetailsBody, DetailsSection } from "./details-section";
import { detailSummary } from "./form-layout";
import { NoticeLine } from "./form-bits";
import { FormAlert, SaveBar } from "./form-footer";
import { FormatField } from "./format-field";
import { IdentityBlock } from "./identity-block";
import { PhotoSection } from "@/components/item-form/photo/photo-section";
import { NotesField, SurfaceFields } from "./surface-fields";
import { VersionChoice, VersionLine, WorkCard } from "./work-block";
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
 * 录入和编辑藏品共用的表单。页面上从上到下只有这几样，一件比一件少人操心：
 *
 * 1. 这是什么：还没定时是一个带联想的标题框（或者类别和名称），定了时是一张作品卡，底下写着版本。
 *    自带的书籍、唱片、游戏一开头只出标题：先从公共目录里找，搜到点一下选上，资料跟着带出来；
 *    目录里没有的、不想从目录里选的，点联想底下的“新建”自己填（见 form-layout.ts 的 pickFirst）。
 * 2. 必须填的：模板里标了必填的字段。自带的模板一个都没有，这一块就不出。
 * 3. 你手里这一份：照片一小条，备注一句。都是想填再填。
 * 4. “更多信息”：入手日期、盒子、标签、模板里选填的字段，最后是目录带出来的资料。一开始收着。
 *
 * 选了标品的类别就有作品和版本两层；不选就是自由添加，只要起个名字。形态决定藏品层有哪些字段、收不收照片。
 * 作品和版本是从目录里或者录过的里面选中的时，它的资料只能看（收在“更多信息”里）；自己录的可以填、可以改。
 * 价格、新旧、放在哪儿这些你手里这一份的事，写在备注里。
 *
 * 拍照进来的，照片放在最上面，一进来就能接着拍。“更多信息”在几种情况下会摊开一次（见下面的 useWhenFirstTrue）：
 * 里面出了错；开始自己填版本、要选照着哪一个填。编辑一件自己填过选填项的，一打开就是摊开的。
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
  const { choosing } = layout;

  // 里面一出错就摊开一次：不然保存不了，却看不见是哪里的问题
  useWhenFirstTrue(ui.errorInside, ui.openDetails);
  // 开始自己填版本、而有能照着填的版本时也摊开一次：“照着哪一个填”的选项和要填的字段都在里面
  useWhenFirstTrue(layout.withBases, ui.openDetails);

  // 已经拍了照片，或者就是来拍照的：照片放在最上面。进表单时就定下来，不会因为后来加了照片忽然挪位置。
  // 编辑的时候反过来：先看见这样东西是什么（作品卡），照片、备注、更多信息依次在后面
  const photosFirst = !layout.editing && (entry === "photo" || initial.photos.length > 0);
  // 编辑一件挂着作品和版本的：类别那几格跟在作品卡后面，不插在照片和卡片中间
  const categoryAfterCard = layout.editing && form.workId !== undefined;
  // 形态的输入框：摆在明面上还是收在“更多信息”里由 layout 说（formatOnSurface / formatInDetails），两边用的是同一个
  const formatField = (
    <FormatField template={template} layout={layout} form={form} error={ui.errorFor("edition.format")} chooseFormat={ui.chooseFormat} />
  );

  return (
    <form
      action={formAction}
      onSubmit={ui.markSubmitted}
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 pb-32 sm:gap-8"
    >
      {/* 表单的全部内容以 JSON 的形式放在这一个字段里提交 */}
      <input type="hidden" name="payload" value={JSON.stringify(buildPayload(form, template))} />
      {continueHref && <input type="hidden" name="continue" value={continueHref} />}

      {notice && <NoticeLine notice={notice} />}

      {/* 每一组都有自己的 key：照片在哪个入口进来时放的位置不一样，只按先后对的话别组会被当成同一组复用 */}
      {photosFirst && <Photos key="photos-first" ui={ui} />}

      {!layout.identified && !categoryAfterCard && <CategoryRow ui={ui} />}

      <WorkSection ui={ui} initial={initial} />

      {!layout.identified && categoryAfterCard && <CategoryRow ui={ui} />}

      {!choosing && (
        <>
          <SurfaceFields
            form={form}
            layout={layout}
            formatField={formatField}
            errorFor={ui.errorFor}
            setLayer={ui.setLayer}
          />
          {!photosFirst && <Photos key="photos" ui={ui} />}
          <NotesField form={form} errorFor={ui.errorFor} setCommon={ui.setCommon} />
          {/* 选填的都收在这里：入口上用一行小字说说里面能填什么，免得要先点开才知道。
              从目录里带出来的资料也在里面，可那是查的、不是填的，不算在人要面对的这几项里 */}
          <DetailsSection
            open={ui.detailsOpen}
            onToggle={ui.setDetailsOpen}
            labels={detailSummary(layout.optional, layout.editing, layout.editsRelations, layout.formatInDetails)}
            errorInside={ui.errorInside}
            filled={ui.filled}
          >
            {/* 里面是日期、盒子、标签、各层选填的字段，最后是目录带出来的资料 */}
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
              setCommon={ui.setCommon}
              chooseBase={ui.chooseBase}
            />
          </DetailsSection>
        </>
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
        editing={layout.editing}
        pending={pending}
        cancelHref={cancelHref}
        box={areas.find((area) => area.id === form.areaId)?.name}
      />
    </form>
  );
}

/** 类别。作品定下来了就不出：那时的类别由选中的作品决定。 */
function CategoryRow({ ui }: { ui: ItemFormUi }) {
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
function WorkSection({ ui, initial }: { ui: ItemFormUi; initial: FormInitial }) {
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
function Photos({ ui }: { ui: ItemFormUi }) {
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
