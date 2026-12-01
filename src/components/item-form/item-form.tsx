"use client";

import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { CameraIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";
import { cn } from "cn";
import { photoParam } from "@/lib/add/flow";
import { logout } from "@/app/login/actions";
import type { SaveState } from "@/app/items/actions";
import { mediaUrl } from "@/lib/media/url";
import {
  FREE_CATEGORY_ID,
  categoryChangeError,
  categoryForTemplate,
  isFreeCategory,
  type CategoryInfo,
} from "@/lib/categories/model";
import { TemplateSet, type TemplateInfo } from "@/lib/templates/model";
import {
  FREE_TEMPLATE,
  FORMAT_KEY,
  FORMAT_LABELS,
  attrLabel,
  badgeLabels,
  defaultFieldLabel,
  editionSummary,
  hasEditionFields,
  layerFields,
  type FieldDef,
  type TemplateDef,
  type Format,
  type Layer,
} from "@/lib/templates/registry";
import { buildUrl } from "@/lib/items/filters";
import { suggestionsFor } from "@/lib/tags/suggestions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CategoryPicker } from "./category-picker";
import { DateField } from "./date-field";
import { CustomAttributesEditor, RelationEditor } from "./editors";
import { FieldInput, NativeSelect, type FieldValue } from "./fields";
import {
  buildPayload,
  carryCode,
  CURRENCIES,
  emptyState,
  toFormState,
  toFormValues,
  toMinorUnits,
  type FormEntry,
  type FormInitial,
  type FormNotice,
  type FormState,
} from "./form-state";
import { PhotoUploader } from "./photo-uploader";
import type { EditionSuggestion, WorkSuggestion } from "./suggestions";
import { TagInput } from "./tag-input";
import { TitlePicker } from "./title-picker";
import { VersionPicker } from "./version-picker";

interface ItemFormProps {
  action: (state: SaveState, formData: FormData) => Promise<SaveState>;
  initial: FormInitial;
  cancelHref: string;
  // 可以放进哪些展示区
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
  // 表单顶上的一句提示，比如扫码之后说明了查到了什么、没查到怎么办
  notice?: FormNotice;
}

const isFormat = (value: unknown): value is Format =>
  value === "physical" || value === "digital";

/** 作品卡上标题下面的一行：作者或艺术家，再加上版本的关键信息。 */
function identitySummary(
  template: TemplateDef,
  work: Record<string, unknown>,
  edition: Record<string, unknown>,
) {
  return [
    ...template.work
      .filter((field) => field.kind === "text")
      .map((field) => attrLabel(template, "work", work, field.key)),
    ...badgeLabels(template, edition),
    ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 照片下面的虚线框，点了才展开上传。 */
function AddPhotosPrompt({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-3xl border border-dashed border-border px-4 py-9 text-center text-sm text-muted-foreground outline-none transition-[border-color,background-color] hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </button>
  );
}

const LAYERS = ["work", "edition", "item"] as const satisfies readonly Layer[];

/** 某一层里要填的字段。形态是单独选的，不算在里面。 */
const fieldsOf = (template: TemplateDef, layer: Layer, format?: Format): FieldDef[] =>
  layerFields(template, layer, format).filter((field) => field.key !== FORMAT_KEY);

/** 各层的字段，键是层的名字 */
type FieldsByLayer = Record<Layer, FieldDef[]>;

/** 填了东西的值。“否”也算填了。 */
const hasValue = (value: FieldValue | undefined) =>
  Array.isArray(value)
    ? value.length > 0
    : typeof value === "boolean"
      ? value
      : value !== undefined && value !== "";

/** “更多信息”里已经填了几项。折叠着的时候写在这个入口上，让人知道里面已经有东西。 */
function filledDetails(form: FormState, fields: FieldsByLayer, digital: boolean): number {
  let count =
    form.relations.length +
    form.custom.filter((row) => row.name.trim() !== "" || row.value.trim() !== "").length;
  for (const layer of LAYERS) {
    for (const field of fields[layer]) if (hasValue(form[layer][field.key])) count += 1;
  }
  // 数字版没有存放位置
  const common = digital
    ? [form.common.price, form.common.source, form.common.notes]
    : [form.common.price, form.common.source, form.common.location, form.common.notes];
  count += common.filter((text) => text.trim() !== "").length;
  if (form.areaId) count += 1;
  if (form.tags.length > 0) count += 1;
  return count;
}

/** “更多信息”折着的时候，入口上用一行小字说说里面都有什么。 */
function detailLabels(fields: FieldsByLayer, showWork: boolean, digital: boolean): string[] {
  return [
    ...(showWork ? [...fields.work.map((field) => field.label), "关联作品"] : []),
    ...fields.edition.map((field) => field.label),
    ...fields.item.map((field) => field.label),
    "自己补充的信息",
    "价格",
    "来源",
    ...(digital ? [] : ["存放位置"]),
    "展示区",
    "标签",
    "备注",
  ];
}

/**
 * 录入和编辑藏品共用的表单。
 * 选了标品的类别就有作品和版本两层；不选就是自由添加，只要起个名字。
 * 形态决定藏品层有哪些字段、收不收照片。
 *
 * 怎么排看是从哪儿进来的：
 * - 拍照进来的，照片在最上面，一进来就能接着拍；
 * - 搜到或者扫到了现成的东西，最上面是一张作品卡，目录里有的信息不用再填，照片先收着；
 * - 手动来填的，从类别开始。
 *
 * 明面上只放名字、入手日期（每个模板都有的默认字段）和各层必填的字段。
 * 失去日期也是默认字段，但录的时候东西刚到手，谈不上失去，所以只在编辑时出现在入手日期旁边。
 * 其余的都收在“更多信息”里，
 * 一开始就填过的（比如编辑一件录好的藏品）、或者里面有填错的时候，它自己会摊开。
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
  // 新建类别、改名之后清单会变，所以自己留一份
  const [list, setList] = useState(categories);
  // 改了模板的字段、新建了模板之后也一样
  const [templateList, setTemplateList] = useState(templates);
  const templateSet = new TemplateSet(templateList);
  const initialTemplate =
    templateSet.def(list.find((item) => item.id === initial.category)?.templateId) ?? FREE_TEMPLATE;
  const [form, setForm] = useState<FormState>(() => toFormState(initial, initialTemplate));

  const selected = list.find((item) => item.id === form.category);
  // 选中的类别用的模板，连同它实际用的字段。没有选，或者类别已经不在了，就按自由添加处理
  const template = templateSet.def(selected?.templateId) ?? FREE_TEMPLATE;
  // 自由添加：没有选类别
  const free = !selected || isFreeCategory(selected);
  // 版本层没有任何要填的东西时，保存会自动建一个默认版本，表单里不出“版本”这一步
  const editionStep = hasEditionFields(template);
  const format = isFormat(form.edition.format) ? form.edition.format : undefined;
  const digital = format === "digital";
  const editing = form.mode === "edit";
  // 来自公共目录的作品和版本不归这个空间，只能引用，不能改
  const sharedWork = editing && Boolean(initial.sharedWork);
  const sharedEdition = editing && Boolean(initial.sharedEdition);
  // 作品已经定下来了（选好了版本、正在挑版本，或者在它下面新增版本）：它的信息是现成的，不用再填
  const identified =
    form.mode === "existing" || form.mode === "pickVersion" || form.mode === "underWork";
  // 正在挑是哪个版本：挑好之前，下面的部分先不显示
  const choosing = form.mode === "pickVersion";
  // 形态只能看、改不了：选中的现成版本带着形态，或者编辑时引用的是公共目录里的版本
  const formatLocked = form.mode === "existing" ? Boolean(format) : editing && sharedEdition;
  // 选用了已有版本，或者引用的是公共目录里的版本时，作品和版本都是现成的，不用再填
  const showEdition =
    template.hasEdition && editionStep && form.mode !== "existing" && !choosing && !sharedEdition;
  const showWork = template.hasEdition && (form.mode === "new" || (editing && !sharedWork));

  // 明面上的是各层必填的字段，其余的收进“更多信息”。哪一层不填，哪一层就两头都没有
  const shown: FieldsByLayer = {
    work: showWork ? fieldsOf(template, "work") : [],
    edition: showEdition ? fieldsOf(template, "edition") : [],
    item: choosing ? [] : fieldsOf(template, "item", format),
  };
  const pick = (keep: (field: FieldDef) => boolean): FieldsByLayer => ({
    work: shown.work.filter(keep),
    edition: shown.edition.filter(keep),
    item: shown.item.filter(keep),
  });
  const required = pick((field) => field.required === true);
  const optional = pick((field) => !field.required);

  // “更多信息”收着还是摊开。一开始里面就填过的，先摊开让人看见
  const [detailsOpen, setDetailsOpen] = useState(
    () => filledDetails(form, optional, digital) > 0,
  );

  // 作品卡下面收着的照片，点了才展开
  const [showPhotos, setShowPhotos] = useState(false);
  const [result, formAction, pending] = useActionState<SaveState, FormData>(action, {});
  // 提交过、而且服务器没有把校验结果送回来，说明保存成功了。页面藏起来时把表单清干净
  const submitted = useRef(false);
  useEffect(() => {
    submitted.current = false;
  }, [result]);
  useLayoutEffect(() => {
    return () => {
      if (!submitted.current) return;
      submitted.current = false;
      setForm(toFormState(initial, initialTemplate));
      setList(categories);
      setTemplateList(templates);
      setShowPhotos(false);
      // 新的一张是空的，“更多信息”也收回去
      setDetailsOpen(false);
    };
    // 只在页面藏起来时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 已经拍了照片，或者就是来拍照的：照片放在最上面。进表单时就定下来，不会因为后来加了照片忽然挪位置
  const photosFirst = entry === "photo" || initial.photos.length > 0;
  // 现成的东西带着封面时，自己的照片先收着
  const coverKnown = identified && form.coverMediaId !== null;

  const detailsFilled = filledDetails(form, optional, digital);
  const detailList = detailLabels(optional, showWork, digital);

  const set = (patch: Partial<FormState>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const setLayer = (layer: Layer, key: string, value: FieldValue) =>
    setForm((previous) => ({ ...previous, [layer]: { ...previous[layer], [key]: value } }));
  const setCommon = (key: keyof FormState["common"], value: string) =>
    setForm((previous) => ({ ...previous, common: { ...previous.common, [key]: value } }));
  const errorFor = (key: string) => result.fieldErrors?.[key];
  /** 某一层的几个字段，各带着自己的错误信息。 */
  const fieldInputs = (layer: Layer, fields: FieldDef[]) =>
    fields.map((field) => (
      <FieldInput
        key={field.key}
        field={field}
        value={form[layer][field.key]}
        error={errorFor(`${layer}.${field.key}`)}
        onChange={(value) => setLayer(layer, field.key, value)}
      />
    ));

  // ---------- 几种会牵动多处内容的操作 ----------

  /** 换类别。null 是自由添加。 */
  const changeCategory = (target: CategoryInfo | null) => {
    const id = target?.id ?? FREE_CATEGORY_ID;
    if (id === form.category) return;
    // 刚新建的类别还没进清单，所以模板跟着类别一起传进来
    const next = templateSet.def(target?.templateId) ?? FREE_TEMPLATE;

    // 编辑时在用同一个模板的类别之间换，作品和版本都还能用，只改类别就行
    if (editing && target && selected?.templateId === target.templateId) {
      set({ category: id });
      return;
    }

    setForm((previous) => {
      // 其余的情况字段全都不一样了，只留下名字、照片、补充的信息、展示区、标签和共通的信息
      const reset = {
        ...emptyState(id, next),
        id: previous.id,
        // 编辑时换了类别也还是在这件藏品上改
        mode: previous.mode === "edit" ? ("edit" as const) : ("new" as const),
        title: previous.title,
        photos: previous.photos,
        coverKey: previous.coverKey,
        custom: previous.custom,
        areaId: previous.areaId,
        tags: previous.tags,
        common: previous.common,
      };
      // 扫到的条码挪到新类别该放的地方：标品的条码字段，或者自由添加的补充信息
      return carryCode(previous, reset, template, next);
    });
  };

  const changeFormat = (next: Format) => {
    setForm((previous) => ({
      ...previous,
      edition: { ...previous.edition, [FORMAT_KEY]: next },
      // 实体和数字的藏品层字段不一样，之前的填写不再适用
      item: {},
      // 数字版不收照片，实体没有版本封面
      photos: next === "digital" ? [] : previous.photos,
      coverKey: next === "digital" ? null : previous.coverKey,
      editionCover: next === "digital" ? previous.editionCover : null,
    }));
  };

  /**
   * 选用一个现成的版本：作品和版本的信息都从它那里来，照片重新开始。
   * 它是另一类标品时，先换成它那个模板的类别：自由添加时贴了一个豆瓣链接，或者在“书籍”里贴了一张唱片的。
   * 从联想里点出来的不会是另一类，那里只列当前类别的作品。
   */
  const pickEdition = (edition: EditionSuggestion) => {
    if (edition.templateId !== selected?.templateId) {
      const target = categoryForTemplate(list, edition.templateId);
      if (target) changeCategory(target);
    }
    set({
      mode: "existing",
      editionId: edition.editionId,
      workId: edition.workId,
      title: edition.workTitle,
      work: toFormValues(edition.workAttributes),
      edition: toFormValues(edition.editionAttributes),
      photos: [],
      coverKey: null,
      // 来自公共目录的版本，封面只能看。先把目录里的封面拿出来显示
      editionCover:
        edition.shared && edition.coverMediaId
          ? {
              key: edition.coverMediaId,
              name: "版本封面",
              mediaId: edition.coverMediaId,
              previewUrl: mediaUrl(edition.coverMediaId, "thumb"),
              status: "done",
            }
          : null,
      editionShared: edition.shared,
      workShared: edition.workShared,
      versionCount: edition.siblings,
      workCoverMediaId: edition.workCoverMediaId,
      workAliases: edition.workAliases,
      coverMediaId: edition.coverMediaId,
      existingUse:
        edition.itemCount > 0
          ? { count: edition.itemCount, itemId: edition.latestItemId }
          : null,
    });
  };

  // 选中了一个作品：它有好几个版本时先挑是哪一个。联想里只有一个版本的作品点了直接选用版本，不会走到这儿；
  // 万一带进来的作品只有一个版本，就在它下面新增
  const pickWork = (work: WorkSuggestion) =>
    set({
      mode: work.editionCount > 1 ? "pickVersion" : "underWork",
      workId: work.workId,
      title: work.title,
      edition: form.edition[FORMAT_KEY] ? { [FORMAT_KEY]: form.edition[FORMAT_KEY] } : {},
      // 作品的信息只用来显示，不能改
      work: toFormValues(work.attributes),
      relations: [],
      photos: [],
      coverKey: null,
      editionCover: null,
      editionShared: false,
      workShared: work.shared,
      versionCount: work.editionCount,
      workCoverMediaId: work.coverMediaId,
      workAliases: work.aliases,
      coverMediaId: work.coverMediaId,
      existingUse: null,
    });

  // 在选中的作品下自己填一个新版本：版本的字段重新填，有实体和数字之分的默认先选实体
  const newVersion = () =>
    set({
      mode: "underWork",
      editionId: undefined,
      edition: template.hasFormat ? { [FORMAT_KEY]: "physical" } : {},
      editionCover: null,
      editionShared: false,
      existingUse: null,
      coverMediaId: form.workCoverMediaId ?? form.coverMediaId,
    });

  // 在“形态”里选了一个。选中的现成版本没带形态时（默认版本就是这样），选了就是在同一个作品下
  // 自己填一个新版本，形态就是选的这个；其余时候就是普通的换形态
  const chooseFormat = (next: Format) => {
    if (form.mode === "existing") {
      // 带着形态的现成版本这一排是锁着的，到不了这儿
      if (format) return;
      newVersion();
    }
    changeFormat(next);
  };

  // “换一个版本”：这个作品有好几个版本时回到挑版本的那一步；只有一个时，就等于自己填一个新版本
  const pickAnother = () =>
    form.versionCount > 1
      ? set({
          mode: "pickVersion",
          editionId: undefined,
          edition: {},
          editionCover: null,
          editionShared: false,
          existingUse: null,
          coverMediaId: form.workCoverMediaId ?? form.coverMediaId,
        })
      : newVersion();

  // 改了标题之后，原来选中的作品和版本就对不上了，改回“新建”，已经填的内容保留
  const changeTitle = (title: string) =>
    set({
      title,
      mode:
        form.mode === "existing" || form.mode === "pickVersion" || form.mode === "underWork"
          ? "new"
          : form.mode,
      editionId: undefined,
      workId: undefined,
      editionShared: false,
      workShared: false,
      versionCount: 0,
      workCoverMediaId: null,
      workAliases: [],
      coverMediaId: null,
      existingUse: null,
    });

  // 去别的页面找东西时，把已经传好的照片和名字带上，回来接着用
  const uploadedIds = form.photos.flatMap((photo) =>
    photo.status === "done" && photo.mediaId ? [photo.mediaId] : [],
  );
  const carry = { photos: photoParam(uploadedIds), q: form.title.trim() || undefined };
  const searchHref = buildUrl("/add", carry);
  const scanHref = buildUrl("/add/scan", carry);

  const priceInvalid =
    form.common.price.trim() !== "" &&
    toMinorUnits(form.common.price, form.common.currency) === undefined;
  // “更多信息”里面有没有错的：收在里面的字段被服务器指了出来，或者里面的价格写得不对
  const outsideErrors = new Set([
    "edition.format",
    ...LAYERS.flatMap((layer) => required[layer].map((field) => `${layer}.${field.key}`)),
  ]);
  const errorInside =
    Object.keys(result.fieldErrors ?? {}).some((key) => !outsideErrors.has(key)) || priceInvalid;
  // 里面一出错就摊开一次：不然保存按钮是灰的，却看不见是哪里的问题。
  // 之后收不收由人决定，入口上会写着“有写得不对的地方”。这是 React 文档里“渲染时按 props 调整 state”的写法，
  // 错误刚出现的那一次渲染会立刻重来一遍，不放在 effect 里
  const [openedForError, setOpenedForError] = useState(false);
  if (errorInside !== openedForError) {
    setOpenedForError(errorInside);
    if (errorInside) setDetailsOpen(true);
  }
  const uploading = form.photos.some((photo) => photo.status === "uploading");
  const sessionExpired = result.error?.includes("登录状态已过期") ?? false;

  const photoSection =
    template.hasEdition && digital && (sharedEdition || form.editionShared) ? (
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
          onChange={(update) =>
            setForm((previous) => ({
              ...previous,
              editionCover: update(previous.editionCover ? [previous.editionCover] : [])[0] ?? null,
            }))
          }
          onCoverChange={() => {}}
        />
      </Section>
    ) : coverKnown && !photosFirst && !showPhotos ? (
      <Section key="photos" title="照片">
        <AddPhotosPrompt onClick={() => setShowPhotos(true)}>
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
          onChange={(update) =>
            setForm((previous) => ({ ...previous, photos: update(previous.photos) }))
          }
          onCoverChange={(coverKey) => set({ coverKey })}
        />
      </Section>
    );

  return (
    <form
      action={formAction}
      onSubmit={() => {
        submitted.current = true;
      }}
      className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-32"
    >
      {/* 表单的全部内容以 JSON 的形式放在这一个字段里提交 */}
      <input type="hidden" name="payload" value={JSON.stringify(buildPayload(form, template))} />
      {continueHref && <input type="hidden" name="continue" value={continueHref} />}

      {notice && (
        <p
          role="status"
          className="flex flex-wrap items-center gap-x-1.5 rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed"
        >
          <span className="min-w-0 flex-1">
            {notice.text}
            {notice.href && " "}
          </span>
          {notice.href && (
            <Link
              href={notice.href}
              className="rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {notice.linkText ?? "看一看"}
            </Link>
          )}
        </p>
      )}

      {/* 每一组都有自己的 key：照片在哪个入口进来时放的位置不一样，只按先后对的话别组会被当成同一组复用 */}
      {photosFirst && photoSection}

      {!identified && (
        <Section key="category" title="类别">
          <CategoryPicker
            categories={list}
            templates={templateList}
            onCategoriesChange={setList}
            onTemplatesChange={setTemplateList}
            value={free ? null : form.category}
            onChange={changeCategory}
            // 编辑时，记了作品和版本的标品只能换成字段相同的类别
            blocked={
              editing
                ? (target) => categoryChangeError(selected, target, Boolean(form.editionId))
                : undefined
            }
          />
        </Section>
      )}

      <Section key="work" title={identified ? "作品" : template.hasEdition ? "作品" : "名称"}>
        {identified ? (
          <>
            <div className="flex items-start gap-4 rounded-2xl bg-foreground/[0.04] p-4">
              <span className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-background">
                {form.coverMediaId && (
                  <img
                    src={mediaUrl(form.coverMediaId, "thumb")}
                    alt=""
                    className="size-full object-contain"
                  />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="font-serif text-lg leading-snug font-medium">{form.title}</p>
                {/* 别名（中文名、简称）放在标题下面，只用来认这是哪个作品 */}
                {form.workAliases.length > 0 && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {form.workAliases.join(" / ")}
                  </p>
                )}
                {identitySummary(template, form.work, form.edition) && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {identitySummary(template, form.work, form.edition)}
                  </p>
                )}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {choosing
                    ? form.workShared
                      ? "来自公共目录，它的版本由目录统一维护。"
                      : "这是已经录过的作品，它的版本都可以直接用。"
                    : form.workShared || form.editionShared
                      ? "来自公共目录，作品和版本的信息由目录统一维护，这里只填你自己这一份。"
                      : "已经录过的作品，下面的信息可以改。"}
                </p>
                <Link
                  href={searchHref}
                  className="self-start rounded text-xs text-muted-foreground underline decoration-gold/60 underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  不是它？重新搜
                </Link>
              </div>
            </div>

            {form.mode === "existing" && form.existingUse && form.existingUse.count > 0 && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                你已经录过 {form.existingUse.count} 份这个版本
                {form.existingUse.itemId && (
                  <>
                    {"，"}
                    <Link
                      href={`/items/${form.existingUse.itemId}`}
                      className="rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      看一看
                    </Link>
                  </>
                )}
                。再录一份也没关系，接着往下填。
              </p>
            )}

            {choosing && form.workId && (
              <VersionPicker
                // 换了作品就重新挂载，卡片的加载状态从头来
                key={form.workId}
                workId={form.workId}
                template={template}
                // 从添加页进来时页面已经把版本读好了；后来在表单里另选的作品没有
                editions={initial.workId === form.workId ? initial.editions : undefined}
                onPick={pickEdition}
                onNew={newVersion}
              />
            )}

            {form.mode === "existing" && editionStep && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
                <span className="min-w-0 flex-1">
                  用的是已经录过的版本
                  {editionSummary(template, form.edition) && (
                    <>：<span className="text-muted-foreground">{editionSummary(template, form.edition)}</span></>
                  )}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={pickAnother}>
                  {form.versionCount > 1 ? "换一个版本" : "自己填一个新版本"}
                </Button>
              </div>
            )}
            {form.mode === "underWork" && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                这是《{form.title}》下的新版本，下面的版本信息要重新填。
              </p>
            )}
          </>
        ) : (
          <>
            <TitlePicker
              template={template}
              value={form.title}
              locked={sharedWork}
              onChange={changeTitle}
              onPickEdition={pickEdition}
              onPickWork={pickWork}
            />

            {(sharedWork || sharedEdition) && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                《{form.title}》来自公共目录，作品和版本的信息由目录统一维护，这里只能改藏品这一层。
              </p>
            )}

            {free && !editing && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                是书、唱片或者游戏？
                <Link
                  href={scanHref}
                  className="ml-1 rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  扫一下条码
                </Link>
                ，或者
                <Link
                  href={searchHref}
                  className="ml-1 rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  搜一下目录
                </Link>
                ；豆瓣上的书和唱片，把条目链接贴到上面就行。信息都不用自己填。
              </p>
            )}
          </>
        )}
      </Section>

      {/* 明面上只有名字、入手日期和各层必填的字段。挑版本的时候先不出 */}
      {!choosing && (
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          <Field
            label={defaultFieldLabel("acquiredAt")}
            render={(id) => (
              <DateField
                id={id}
                value={form.common.acquiredAt}
                onChange={(value) => setCommon("acquiredAt", value)}
              />
            )}
          />
          {/* 失去日期只在编辑时出：录的时候东西刚到手，谈不上失去 */}
          {editing && (
            <Field
              label={defaultFieldLabel("lostAt")}
              hint="不再拥有它的那一天：卖了、送人了、丢了都算"
              render={(id) => (
                <DateField
                  id={id}
                  value={form.common.lostAt}
                  onChange={(value) => setCommon("lostAt", value)}
                />
              )}
            />
          )}
          {fieldInputs("work", required.work)}
          {template.hasFormat && (
            <div className="flex min-w-0 flex-col gap-2">
              <Label>形态</Label>
              <div
                role="radiogroup"
                aria-label="形态"
                className="inline-flex h-9 w-fit items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1 pointer-coarse:h-11"
              >
                {(["physical", "digital"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={format === value}
                    disabled={formatLocked}
                    onClick={() => chooseFormat(value)}
                    className={cn(
                      "h-7 rounded-full px-5 text-sm outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none pointer-coarse:h-9",
                      format === value
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {FORMAT_LABELS[value]}
                  </button>
                ))}
              </div>
              {/* 默认版本没带形态：不选也能存，选了就是在同一个作品下自己填一个新版本 */}
              {form.mode === "existing" && !format && (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  这个版本没记是实体还是数字，不选也能存。选了的话，就是在同一个作品下填一个自己的版本。
                </p>
              )}
              {errorFor("edition.format") && (
                <p className="text-xs text-destructive">{errorFor("edition.format")}</p>
              )}
            </div>
          )}
          {fieldInputs("edition", required.edition)}
          {fieldInputs("item", required.item)}
        </div>
      )}

      {!photosFirst && !choosing && photoSection}

      {/* 选填的都收在这里：入口上用一行小字说说里面有什么，免得要先点开才知道 */}
      {!choosing && (
        <details
          open={detailsOpen}
          onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
          className="group rounded-2xl border border-border px-4 py-3"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-90" />
            <span className="shrink-0 font-medium">更多信息</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {detailList.join("、")}
            </span>
            {/* 里面填过的、写错的，收着的时候都写在入口上 */}
            <span
              className={cn(
                "shrink-0 text-xs",
                errorInside ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {errorInside
                ? "有写得不对的地方"
                : detailsFilled > 0
                  ? `已填 ${detailsFilled} 项`
                  : "选填"}
            </span>
          </summary>

          <div className="mt-4 flex flex-col gap-8 border-t border-border pt-6">
            {showWork && (
              <Section title="作品">
                {optional.work.length > 0 && <FieldGrid>{fieldInputs("work", optional.work)}</FieldGrid>}
                <RelationEditor
                  relations={form.relations}
                  onChange={(relations) => set({ relations })}
                  excludeWorkId={editing ? form.workId : undefined}
                />
              </Section>
            )}

            {showEdition && optional.edition.length > 0 && (
              <Section
                title="版本"
                extra={
                  editing && sharedEditionCount > 1 ? (
                    <span className="text-xs text-muted-foreground">
                      有 {sharedEditionCount} 个藏品共用这个版本，改了会一起变
                    </span>
                  ) : undefined
                }
              >
                <FieldGrid>{fieldInputs("edition", optional.edition)}</FieldGrid>
              </Section>
            )}

            {/* 标品有自己的字段，自己补充的信息跟在后面；自由添加没有，这一组就是它 */}
            {optional.item.length > 0 ? (
              <Section title="藏品">
                <FieldGrid>{fieldInputs("item", optional.item)}</FieldGrid>
                <CustomAttributesEditor
                  heading="自己补充的信息"
                  rows={form.custom}
                  onChange={(custom) => set({ custom })}
                  errors={result.fieldErrors}
                />
              </Section>
            ) : (
              <Section title="自己补充的信息">
                <CustomAttributesEditor
                  rows={form.custom}
                  onChange={(custom) => set({ custom })}
                  errors={result.fieldErrors}
                />
              </Section>
            )}

            <Section title="入手和保管">
              <FieldGrid>
                <Field
                  label="价格"
                  error={priceInvalid ? "价格要是数字，而且不能是负数" : errorFor("price")}
                  render={(id) => (
                    <div className="flex items-center gap-2">
                      <Input
                        id={id}
                        inputMode="decimal"
                        placeholder="0.00"
                        aria-invalid={priceInvalid}
                        className="flex-1"
                        value={form.common.price}
                        onChange={(event) => setCommon("price", event.target.value)}
                      />
                      <NativeSelect
                        aria-label="币种"
                        className="w-28 shrink-0"
                        value={form.common.currency}
                        onChange={(event) => setCommon("currency", event.target.value)}
                      >
                        {CURRENCIES.map((currency) => (
                          <option key={currency.value} value={currency.value}>
                            {currency.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                />
                <Field
                  label="来源"
                  error={errorFor("source")}
                  render={(id) => (
                    <Input
                      id={id}
                      placeholder="比如 某家店、朋友送的"
                      value={form.common.source}
                      onChange={(event) => setCommon("source", event.target.value)}
                    />
                  )}
                />
                {!digital && (
                  <Field
                    label="存放位置"
                    error={errorFor("location")}
                    render={(id) => (
                      <Input
                        id={id}
                        placeholder="比如 书房第二个柜子"
                        value={form.common.location}
                        onChange={(event) => setCommon("location", event.target.value)}
                      />
                    )}
                  />
                )}
                <Field
                  label="展示区"
                  error={errorFor("areaId")}
                  render={(id) => (
                    <NativeSelect
                      id={id}
                      value={form.areaId}
                      onChange={(event) => set({ areaId: event.target.value })}
                    >
                      <option value="">未归类</option>
                      {areas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                />
                <div className="sm:col-span-2">
                  <TagInput
                    value={form.tags}
                    onChange={(tags) => set({ tags })}
                    used={usedTags}
                    suggestions={suggestionsFor(template, usedTags)}
                    error={errorFor("tags")}
                  />
                </div>
                <Field
                  label="备注"
                  error={errorFor("notes")}
                  className="sm:col-span-2"
                  render={(id) => (
                    <Textarea
                      id={id}
                      rows={3}
                      value={form.common.notes}
                      onChange={(event) => setCommon("notes", event.target.value)}
                    />
                  )}
                />
              </FieldGrid>
            </Section>
          </div>
        </details>
      )}

      {result.error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 p-4 text-sm text-destructive"
        >
          <span className="min-w-0 flex-1">{result.error}</span>
          {sessionExpired && (
            <form action={logout}>
              <Button type="submit" variant="outline" size="sm">
                去重新登录
              </Button>
            </form>
          )}
        </div>
      )}

      {/* 保存和取消浮在页面底部，像一颗胶囊，不挡住表单 */}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-10 flex justify-center px-4">
        <div
          className={cn(
            "pointer-events-auto flex w-auto items-center gap-2 rounded-full border border-border bg-popover/90 py-2 pr-2 pl-5 shadow-[0_18px_44px_-16px_rgba(0,0,0,0.55)] backdrop-blur-md",
            continueHref ? "max-w-[min(100%,36rem)]" : "max-w-[min(100%,28rem)]",
          )}
        >
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
            {choosing
              ? "先选一个版本"
              : uploading
                ? "照片还在上传…"
                : Object.keys(result.fieldErrors ?? {}).length > 0
                  ? "有必填项没填好，请检查上面标红的字段"
                  : priceInvalid
                    ? "价格写得不对，请检查标红的字段"
                    : ""}
          </span>
          {/* 还在挑版本时先收起来：它这时候是灰的，留着会把“先选一个版本”挤出屏幕 */}
          {continueHref && !choosing && (
            <Button
              type="submit"
              name="then"
              value="again"
              variant="outline"
              className="shrink-0"
              disabled={pending || uploading || priceInvalid}
            >
              {continueLabel}
            </Button>
          )}
          <Button type="button" variant="ghost" asChild className="shrink-0">
            <Link href={cancelHref}>取消</Link>
          </Button>
          <Button
            type="submit"
            className="shrink-0"
            disabled={pending || uploading || priceInvalid || choosing}
          >
            {pending && <Loader2Icon className="animate-spin" />}
            {editing ? "保存修改" : "保存"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** 表单的一组。左边是小标题，后面拖一条细线，不用方框也分得清。 */
function Section({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <h2 className="shrink-0 text-[13px] font-medium tracking-[0.2em]">{title}</h2>
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
        {extra}
      </div>
      {children}
    </section>
  );
}

/** 一个带标签的输入项。控件通过 id 和标签关联起来。 */
function Field({
  label,
  error,
  hint,
  className,
  render,
}: {
  label: string;
  error?: string;
  // 控件下面的一句说明
  hint?: string;
  className?: string;
  // 接收控件的 id，把它交给里面的 input 或者 select
  render: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {render(id)}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : (
        hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** 一组字段，宽的时候排两列。 */
function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{children}</div>;
}
