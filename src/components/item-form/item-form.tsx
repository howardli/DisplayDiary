"use client";

// 录入和编辑藏品共用的表单，以及同目录下的添加起点（add-hub.tsx）和连续录入提示（saved-notice.tsx）。
// 这里只管把表单各部分按顺序拼起来：
// 状态与生命周期在 use-item-form.ts，操作接线在 use-form-actions.ts，状态转换在 form-transitions.ts，布局规则在 form-layout.ts；
// 各区块在 form-sections.tsx、identity-block.tsx、work-block.tsx、surface-fields.tsx、photo/photo-section.tsx、details-section.tsx、form-footer.tsx。
import { useState } from "react";
import type { FormEntry } from "@/lib/add/flow";
import type { CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { DetailsBody, DetailsSection } from "./details-section";
import { NoticeLine } from "./form-bits";
import { FormAlert, SaveBar } from "./form-footer";
import { detailSummary } from "./form-layout";
import { CategoryRow, Photos, WorkSection } from "./form-sections";
import { buildPayload, continueTarget, type FormInitial, type FormNotice } from "./form-state";
import { FormatField } from "./format-field";
import { NotesField, SurfaceFields } from "./surface-fields";
import { useItemForm, useWhenFirstTrue, type ItemFormAction } from "./use-item-form";

interface ItemFormProps {
  action: ItemFormAction;
  initial: FormInitial;
  cancelHref: string;
  // 这个空间里的盒子。每件藏品都要放在一个盒子里
  areas: { id: string; name: string; path?: string }[];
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
  // “保存并再来一个”刚存好的那一件编号：同页连录时靠它触发一次干净重置
  savedId?: string;
  // 表单顶上的一句提示，比如贴的豆瓣链接刚刚收录进了目录
  notice?: FormNotice;
}

/**
 * 录入和编辑藏品共用的表单。外层只负责在同页连录（新 savedId 出现）时换 key 让表单彻底重来；
 * SavedNotice 清掉网址上的 saved 参数时 key 不动，不打断正在填的下一件。
 */
export function ItemForm({ savedId, ...props }: ItemFormProps) {
  const [resetKey, setResetKey] = useState(savedId ?? "");
  if (savedId && savedId !== resetKey) setResetKey(savedId);

  return <ItemFormInner key={resetKey} {...props} />;
}

/**
 * 页面上从上到下只有这几样，一件比一件少人操心：
 *
 * 1. 这是什么：还没定时是一个带联想的标题框（或者类别和名称），定了时是一张作品卡，底下写着版本。
 *    基本信息或版本上有要填的，一开头只出标题：先看它是不是已经有的，录过的、目录里有的，搜到点一下选上，
 *    资料跟着带出来；是新的，点联想底下的“新建”自己填（见 form-layout.ts 的 pickFirst）。
 * 2. 必须填的：模板里标了必填的字段。预制的三个一个都没有，这一块就不出。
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
function ItemFormInner({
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
}: Omit<ItemFormProps, "savedId">) {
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
    <FormatField
      template={template}
      layout={layout}
      error={ui.errorFor("item.format")}
      chooseFormat={ui.chooseFormat}
    />
  );

  const nextContinueHref = continueTarget(continueHref, entry, form.category);

  return (
    <form
      action={formAction}
      onSubmit={ui.markSubmitted}
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 pb-32 sm:gap-8"
    >
      {/* 表单的全部内容以 JSON 的形式放在这一个字段里提交 */}
      <input type="hidden" name="payload" value={JSON.stringify(buildPayload(form, template))} />
      {nextContinueHref && <input type="hidden" name="continue" value={nextContinueHref} />}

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
            labels={detailSummary(
              layout.optional,
              layout.editing,
              layout.editsRelations,
              layout.formatInDetails,
            )}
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
        <FormAlert error={result.error} sessionExpired={Boolean(result.expired)} />
      )}

      <SaveBar
        choosing={choosing}
        pickFirst={layout.pickFirst}
        uploading={form.photos.some((photo) => photo.status === "uploading")}
        hasFieldErrors={Object.keys(result.fieldErrors ?? {}).length > 0}
        continueHref={nextContinueHref}
        continueLabel={continueLabel}
        editing={layout.editing}
        pending={pending}
        cancelHref={cancelHref}
        box={(() => {
          const area = areas.find((entry) => entry.id === form.areaId);
          return area ? (area.path ?? area.name) : undefined;
        })()}
      />
    </form>
  );
}
