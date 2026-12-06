"use client";

import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { CameraIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";
import { cn } from "cn";
import { photoParam } from "@/lib/add/flow";
import { logout } from "@/app/login/actions";
import { addHref, scanHref } from "@/lib/areas/links";
import type { SaveState } from "@/app/items/actions";
import { workNames } from "@/lib/catalog/names";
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
  FORMAT_FIELD,
  FORMAT_KEY,
  FORMAT_LABELS,
  attrLabel,
  badgeLabels,
  defaultFieldLabel,
  editionSummary,
  fieldValueLabel,
  hasEditionFields,
  type FieldDef,
  type TemplateDef,
  type Format,
  type Layer,
} from "@/lib/templates/registry";
import { suggestionsFor } from "@/lib/tags/suggestions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CategoryPicker } from "./category-picker";
import { DateField } from "./date-field";
import { RelationEditor } from "./editors";
import { FieldInput, NativeSelect, type FieldValue, type FormValues } from "./fields";
import {
  baseOf,
  buildPayload,
  carryCode,
  emptyState,
  entryFields,
  hasValue,
  storedCover,
  toFormState,
  toFormValues,
  type EditionBase,
  type FormEntry,
  type FormInitial,
  type FormNotice,
  type FormState,
} from "./form-state";
import { PhotoUploader, type PhotoDraft } from "./photo-uploader";
import type { EditionSuggestion, WorkSuggestion } from "./suggestions";
import { EDITION_LABELS, THING_LABELS } from "@/lib/items/source";
import { TagInput } from "./tag-input";
import { TitlePicker } from "./title-picker";
import { VersionPicker } from "./version-picker";

interface ItemFormProps {
  action: (state: SaveState, formData: FormData) => Promise<SaveState>;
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
  // 表单顶上的一句提示，比如扫码之后说明了查到了什么、没查到怎么办
  notice?: FormNotice;
}

const isFormat = (value: unknown): value is Format =>
  value === "physical" || value === "digital";

// 表单里记着的是“选中的作品”的中文名和别名，字段名前面带着 work；交给 workNames 之前先对上名字
const formWorkNames = (form: FormState): string[] =>
  workNames({ chineseName: form.workChineseName, aliases: form.workAliases });

/**
 * 选一个现成的版本时表单里先拿着它的封面。目录里的版本带着封面时只能看，先拿出来显示；
 * 自己填的数字版原来就有封面时能换。版本自己没有封面时是 null
 */
function coverOf(edition: EditionSuggestion): PhotoDraft | null {
  const mediaId = edition.source === "catalog" ? edition.coverMediaId : edition.ownCoverMediaId;
  return mediaId ? storedCover(mediaId) : null;
}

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

/** 各层的字段，键是层的名字 */
type FieldsByLayer = Record<Layer, FieldDef[]>;

/** “更多信息”里已经填了几项。折叠着的时候写在这个入口上，让人知道里面已经有东西。 */
function filledDetails(form: FormState, fields: FieldsByLayer): number {
  let count = form.relations.length;
  for (const layer of LAYERS) {
    for (const field of fields[layer]) if (hasValue(form[layer][field.key])) count += 1;
  }
  // 盒子不算：新录的藏品总是带着进来的那个盒子，它是默认值，不是人填过的东西
  if (form.tags.length > 0) count += 1;
  return count;
}

/**
 * “更多信息”折着的时候，入口上用一行小字说说里面都有什么。
 * withRelations：关联作品的编辑器也在里面。withFormat：形态也收在里面（见下面的 formatOnSurface）
 */
function detailLabels(
  fields: FieldsByLayer,
  withRelations: boolean,
  withFormat: boolean,
): string[] {
  return [
    ...fields.work.map((field) => field.label),
    ...(withRelations ? ["关联"] : []),
    ...(withFormat ? ["形态"] : []),
    ...fields.edition.map((field) => field.label),
    ...fields.item.map((field) => field.label),
    "盒子",
    "标签",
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
 * 表单上出的字段只有两种：每个模板都有的默认字段（名字、入手日期、备注……），和模板里定义的字段，模板里有什么就出什么。
 * 自带的书籍、唱片、游戏，作品和版本上没有一个必填的：必须写的只有名字，其余想填再填；
 * 价格、新旧、放在哪儿这些你手里这一份的事，写在备注里。
 * 作品和版本是从目录里或者录过的里面选中的时，同样的字段带着值出现，只能看不能改；自己录的可以填、可以改。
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
  // 编辑的是已有的一件：表单带着它的编号。换成别的版本的那一步（pickVersion）也还是编辑
  const editing = form.id !== undefined;
  // 作品已经定下来了（选好了版本、正在挑版本，或者在它下面新增版本）
  const identified =
    form.mode === "existing" || form.mode === "pickVersion" || form.mode === "underWork";
  // 正在挑是哪个版本：挑好之前，下面的部分先不显示
  const choosing = form.mode === "pickVersion";
  // 能不能改只看归属，不看是从哪儿进到表单的：目录里的只能引用，自己录的、自己填的能填能改
  // （见 src/lib/items/source.ts）。新建时东西还没定，当然能填；编辑时也是，改的是自己录的那一部分，
  // 还没记东西和版本的旧藏品改成标品时新填的也算。所以能填的（editable）和带着值只能看的（locked）
  // 用同一套字段，只是一个是输入框，一个是带底色的文字
  const workLocked = editing
    ? form.workSource === "catalog"
    : form.mode !== "new" && form.workSource !== "own";
  const editionLocked =
    (form.mode === "existing" || editing) && form.editionSource === "catalog";
  // 形态：选中的目录版本只能看。它没带形态时（条目页上没写介质的唱片就是这样）还能选：
  // 选了就是照着它填一个自己的版本，只改形态（见 chooseFormat）
  const formatLocked =
    form.mode === "existing" || editing ? editionLocked && Boolean(format) : false;
  const showWork = template.hasEdition && !choosing;
  const showEdition = template.hasEdition && editionStep && !choosing;

  // 表单上出的字段：模板里有什么就是什么，自己录的和选中的用的是同一套。形态是单独选的，不在其中
  const shown: FieldsByLayer = {
    work: showWork ? entryFields(template, "work") : [],
    edition: showEdition ? entryFields(template, "edition", format) : [],
    item: choosing ? [] : entryFields(template, "item", format),
  };
  // 带出来的只出有值的，空着的不占地方
  const brought = (layer: Layer, fields: FieldDef[]) =>
    fields.filter((field) => hasValue(form[layer][field.key]));
  const locked: FieldsByLayer = {
    work: workLocked ? brought("work", shown.work) : [],
    edition: editionLocked ? brought("edition", shown.edition) : [],
    item: [],
  };
  const editable: FieldsByLayer = {
    work: workLocked ? [] : shown.work,
    edition: editionLocked ? [] : shown.edition,
    item: shown.item,
  };
  // 能填的字段里，明面上的是各层必填的，其余的收进“更多信息”。哪一层不填，哪一层就两头都没有
  const pick = (keep: (field: FieldDef) => boolean): FieldsByLayer => ({
    work: editable.work.filter(keep),
    edition: editable.edition.filter(keep),
    item: editable.item.filter(keep),
  });
  const required = pick((field) => field.required === true);
  const optional = pick((field) => !field.required);
  // 形态摆在哪儿：明面上还有别的要填时跟着摆在明面上；像自带的模板这样，必填的只有名字，
  // 它就收进“更多信息”（挑版本的时候两头都不出），默认实体，想记成数字版的去那里点一下
  const formatOnSurface = LAYERS.some((layer) => required[layer].length > 0);
  const formatInDetails = template.hasFormat && !choosing && !formatOnSurface;
  // “更多信息”里的字段：能填的选填项，加上选中作品和版本时带出来的
  const inDetails: FieldsByLayer = {
    work: [...locked.work, ...optional.work],
    edition: [...locked.edition, ...optional.edition],
    item: optional.item,
  };

  // “更多信息”收着还是摊开。一开始里面就有内容的（填过的、带出来的），先摊开让人看见
  const [detailsOpen, setDetailsOpen] = useState(() => filledDetails(form, inDetails) > 0);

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

  // 带出来的形态收在这里时也是一格只能看的值，一起算进去
  const detailsFilled =
    filledDetails(form, inDetails) + (formatLocked && formatInDetails ? 1 : 0);
  const detailList = detailLabels(
    inDetails,
    // 关联的编辑器和能改的字段一起出：新建作品时，或者编辑自己录的作品时
    showWork && !workLocked && (form.mode === "new" || editing),
    formatInDetails,
  );

  const set = (patch: Partial<FormState>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const setLayer = (layer: Layer, key: string, value: FieldValue) =>
    setForm((previous) => ({ ...previous, [layer]: { ...previous[layer], [key]: value } }));
  const setCommon = (key: keyof FormState["common"], value: string) =>
    setForm((previous) => ({ ...previous, common: { ...previous.common, [key]: value } }));
  const errorFor = (key: string) => result.fieldErrors?.[key];
  /** 某一层的几个字段，各带着自己的错误信息。 */
  /** 选中作品或版本时带出来的字段：标签和能填的一样，带着值，只能看。 */
  const lockedInputs = (layer: Layer) =>
    locked[layer].map((field) => (
      <LockedField key={field.key} field={field} value={form[layer][field.key]} />
    ));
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
      // 其余的情况字段全都不一样了，只留下名字、照片、两个日期、备注、展示区和标签
      const reset = {
        ...emptyState(id, next),
        id: previous.id,
        // 编辑时换了类别也还是在这件藏品上改
        mode: previous.mode === "edit" ? ("edit" as const) : ("new" as const),
        title: previous.title,
        photos: previous.photos,
        coverKey: previous.coverKey,
        areaId: previous.areaId,
        tags: previous.tags,
        common: previous.common,
      };
      // 扫到的条码挪到新类别该放的地方：标品的条码字段在版本上，自由添加的在藏品上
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
      // 版本的封面：目录里的版本带着封面时只能看，先拿出来显示；
      // 自己填的数字版原来就有封面时能换，没换的话保存时原样带回去（见 form-state.ts 的 buildPayload）
      editionCover: coverOf(edition),
      editionSource: edition.source,
      workSource: edition.workSource,
      // 选了现成的版本就不是在照着谁填了
      bases: [],
      baseId: null,
      versionCount: edition.siblings,
      workCoverMediaId: edition.workCoverMediaId,
      workChineseName: edition.workChineseName,
      workAliases: edition.workAliases,
      coverMediaId: edition.coverMediaId,
      existingUse:
        edition.itemCount > 0
          ? { count: edition.itemCount, itemId: edition.latestItemId }
          : null,
    });
  };

  // 选中了一个作品：它有好几个版本时先挑是哪一个。联想里只有一个版本的作品点了直接选用版本，不会走到这儿；
  // 万一带进来的作品只有一个版本，就在它下面新增，那一个版本就是能照着填的底子
  const pickWork = (work: WorkSuggestion) =>
    set({
      mode: work.editionCount > 1 ? "pickVersion" : "underWork",
      workId: work.workId,
      title: work.title,
      edition: form.edition[FORMAT_KEY] ? { [FORMAT_KEY]: form.edition[FORMAT_KEY] } : {},
      work: toFormValues(work.attributes),
      relations: [],
      photos: [],
      coverKey: null,
      editionCover: null,
      editionSource: null,
      workSource: work.source,
      versionCount: work.editionCount,
      bases: work.editionCount > 1 || !work.onlyEdition ? [] : [baseOf(work.onlyEdition)],
      baseId: null,
      workCoverMediaId: work.coverMediaId,
      workChineseName: work.chineseName,
      workAliases: work.aliases,
      coverMediaId: work.coverMediaId,
      existingUse: null,
    });

  /**
   * 在选中的作品下自己填一个新版本。bases 是这个作品名下已有的版本，可以照着其中一个填：
   * 选了底子，它的资料就先填进来，改哪儿留哪儿（见 chooseBase）。edition 不给时字段重新填，有实体和数字之分的默认先选实体。
   */
  const startOwn = (bases: EditionBase[], edition?: FormValues, baseId: string | null = null) =>
    set({
      mode: "underWork",
      editionId: undefined,
      edition: edition ?? (template.hasFormat ? { [FORMAT_KEY]: "physical" } : {}),
      editionCover: null,
      editionSource: null,
      existingUse: null,
      coverMediaId: form.workCoverMediaId ?? form.coverMediaId,
      bases,
      baseId,
    });

  // 挑版本的那一步点了“自己填”：它读到的版本清单带过来，都是能照着填的
  const newVersion = (bases: EditionBase[] = []) => startOwn(bases);

  // 照着哪一个填：底子的资料预填进来，形态现在选的是什么就留什么，底子自己带着形态时用它的。
  // 选回“不照着”，字段清掉，形态留着
  const chooseBase = (baseId: string) => {
    const base = form.bases.find((candidate) => candidate.editionId === baseId);
    const { [FORMAT_KEY]: currentFormat } = form.edition;
    if (!base) {
      set({
        baseId: null,
        edition: currentFormat ? { [FORMAT_KEY]: currentFormat } : {},
      });
      return;
    }
    const { [FORMAT_KEY]: baseFormat, ...fields } = toFormValues(base.attributes);
    const next = baseFormat ?? currentFormat;
    setForm((previous) => ({
      ...previous,
      baseId,
      edition: next ? { [FORMAT_KEY]: next, ...fields } : fields,
      // 底子的形态和现在的不一样：藏品层的字段和照片按新形态重来，同 changeFormat
      ...(baseFormat !== undefined && baseFormat !== currentFormat
        ? {
            item: {},
            photos: baseFormat === "digital" ? [] : previous.photos,
            coverKey: baseFormat === "digital" ? null : previous.coverKey,
          }
        : {}),
    }));
  };

  // “照着哪一个填”的选项上写什么：版本的说明；自己填过的标一下，目录里的不标
  const baseLabel = (base: EditionBase) =>
    `${editionSummary(template, base.attributes) || "版本"}${base.source === "own" ? "（你填的）" : ""}`;

  // 在“形态”里选了一个。选中的目录版本没带形态时（默认版本、电脑上的游戏就是这样），它改不了：
  // 选了就是照着它填一个自己的版本，资料都带过来，只改形态。其余时候就是普通的换形态
  const chooseFormat = (next: Format) => {
    if (form.mode === "existing" && form.editionSource !== "own") {
      // 带着形态的目录版本这一排是锁着的，到不了这儿
      if (format) return;
      const fields = { ...form.edition };
      delete fields[FORMAT_KEY];
      const base: EditionBase = {
        editionId: form.editionId!,
        source: "catalog",
        attributes: form.edition,
      };
      startOwn([base], { ...fields, [FORMAT_KEY]: next }, base.editionId);
      return;
    }
    changeFormat(next);
  };

  // “换一个版本”：这个东西有好几个版本时回到挑版本的那一步；只有一个时，就是照着它填一个新的
  const pickAnother = () =>
    form.versionCount > 1
      ? set({
          mode: "pickVersion",
          editionId: undefined,
          edition: {},
          editionCover: null,
          editionSource: null,
          existingUse: null,
          coverMediaId: form.workCoverMediaId ?? form.coverMediaId,
          bases: [],
          baseId: null,
        })
      : newVersion(
          form.editionId && form.editionSource
            ? [{ editionId: form.editionId, source: form.editionSource, attributes: form.edition }]
            : [],
        );

  // 编辑时的“换成别的版本”：记下现在的样子，回到挑版本那一步。不换了就原样回来
  const beforeSwap = useRef<FormState | null>(null);
  const swapVersion = () => {
    beforeSwap.current = form;
    set({
      mode: "pickVersion",
      editionId: undefined,
      edition: {},
      editionCover: null,
      editionSource: null,
      existingUse: null,
      bases: [],
      baseId: null,
    });
  };
  const keepVersion = () => {
    if (beforeSwap.current) setForm(beforeSwap.current);
    beforeSwap.current = null;
  };

  // 编辑时换到了别的版本上：藏品改挂着它。挑的都是同一样东西下的版本，标题和基本信息不用动。
  // 自己填过的版本照常能改；形态跟着新版本走，藏品层的字段和照片按新形态重来
  const repoint = (edition: EditionSuggestion) => {
    beforeSwap.current = null;
    const next = edition.editionAttributes.format;
    setForm((previous) => ({
      ...previous,
      mode: "edit",
      editionId: edition.editionId,
      edition: toFormValues(edition.editionAttributes),
      editionSource: edition.source,
      editionCover: coverOf(edition),
      ...(next !== previous.edition.format
        ? {
            item: {},
            photos: next === "digital" ? [] : previous.photos,
            coverKey: next === "digital" ? null : previous.coverKey,
          }
        : {}),
    }));
  };

  // 改了标题：在已有的东西下填着的时候，原来选中的东西和版本就对不上了，改回“新建”，已经填的内容保留。
  // 编辑时标题是那样东西的名字，改它就是改名（目录里的东西标题框是只读的，只有自己录的能改）
  const changeTitle = (title: string) =>
    set(
      editing
        ? { title }
        : {
            title,
            mode: "new",
            editionId: undefined,
            workId: undefined,
            editionSource: null,
            workSource: null,
            versionCount: 0,
            bases: [],
            baseId: null,
            workCoverMediaId: null,
            workChineseName: null,
            workAliases: [],
            coverMediaId: null,
            existingUse: null,
          },
    );

  // 去别的页面找东西时，把已经传好的照片和名字带上，回来接着用
  const uploadedIds = form.photos.flatMap((photo) =>
    photo.status === "done" && photo.mediaId ? [photo.mediaId] : [],
  );
  // 去目录里找、去扫码，都还在当前选的这个盒子里录，照片和名字跟着走
  const carry = { photos: photoParam(uploadedIds), q: form.title.trim() || undefined };
  const searchLink = addHref(form.areaId, carry);
  const scanLink = scanHref(form.areaId, carry);

  // “更多信息”里面有没有错的：收在里面的字段被服务器指了出来。形态收在里面时，它的错也算里面
  const outsideErrors = new Set([
    ...(formatOnSurface ? ["edition.format"] : []),
    ...LAYERS.flatMap((layer) =>
      required[layer].map((field) => `${layer}.${field.key}`),
    ),
  ]);
  const errorInside = Object.keys(result.fieldErrors ?? {}).some((key) => !outsideErrors.has(key));
  // 里面一出错就摊开一次：不然保存按钮是灰的，却看不见是哪里的问题。
  // 之后收不收由人决定，入口上会写着“有写得不对的地方”。这是 React 文档里“渲染时按 props 调整 state”的写法，
  // 错误刚出现的那一次渲染会立刻重来一遍，不放在 effect 里
  const [openedForError, setOpenedForError] = useState(false);
  if (errorInside !== openedForError) {
    setOpenedForError(errorInside);
    if (errorInside) setDetailsOpen(true);
  }
  // 在表单里选中了带着资料的作品或版本：带出来的字段在“更多信息”里，也摊开一次让人看见。写法同上
  const broughtOut = locked.work.length + locked.edition.length;
  const [openedForBrought, setOpenedForBrought] = useState(false);
  if (broughtOut > 0 !== openedForBrought) {
    setOpenedForBrought(broughtOut > 0);
    if (broughtOut > 0) setDetailsOpen(true);
  }
  // 开始自己填版本、而有能照着填的版本时，“更多信息”也摊开一次：“照着哪一个填”的选项在里面。写法同上。
  // 版本层没有要填的东西的模板（手办这类）不出“版本”这一组，也就没有照着填这一说
  const withBases = editionStep && form.mode === "underWork" && form.bases.length > 0;
  const [openedForBases, setOpenedForBases] = useState(false);
  if (withBases !== openedForBases) {
    setOpenedForBases(withBases);
    if (withBases) setDetailsOpen(true);
  }
  const uploading = form.photos.some((photo) => photo.status === "uploading");
  const sessionExpired = result.error?.includes("登录状态已过期") ?? false;

  // 形态。它决定藏品层有哪些字段、收不收照片。收在“更多信息”里时占满一行，说明才放得下。
  // 选中的版本带着形态时，它也是带出来的，只能看
  const formatField =
    !template.hasFormat || choosing ? null : formatLocked ? (
      <LockedField
        field={FORMAT_FIELD}
        value={format}
        className={cn(!formatOnSurface && "sm:col-span-2")}
      />
    ) : (
      <div className={cn("flex min-w-0 flex-col gap-2", !formatOnSurface && "sm:col-span-2")}>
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
        {/* 目录里的版本没带形态：不选也能存，选了就是照着它填一个自己的版本 */}
        {form.mode === "existing" && form.editionSource === "catalog" && !format && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            这个版本没记是实体还是数字，不选也能存。选了的话，就是照着它填一个你自己的版本，只改形态。
          </p>
        )}
        {errorFor("edition.format") && (
          <p className="text-xs text-destructive">{errorFor("edition.format")}</p>
        )}
      </div>
    );

  const photoSection =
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

        <Section key="work" title={template.hasEdition ? "版本" : "名称"}>
        {identified ? (
          <>
            <div
              data-slot="work-card"
              className="flex items-start gap-4 rounded-2xl bg-foreground/[0.04] p-4"
            >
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
                {/* 中文名和别名放在标题下面，只用来认这是哪个作品 */}
                {formWorkNames(form).length > 0 && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {formWorkNames(form).join(" / ")}
                  </p>
                )}
                {identitySummary(template, form.work, form.edition) && (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {identitySummary(template, form.work, form.edition)}
                  </p>
                )}
                {/* 来源：东西是哪儿的、版本是哪儿的。能不能改就看它 */}
                <p className="text-xs leading-relaxed text-muted-foreground" data-slot="source">
                  {form.workSource && `${THING_LABELS[form.workSource]} · `}
                  {choosing
                    ? "挑一个版本"
                    : form.mode === "underWork"
                      ? EDITION_LABELS.own
                      : form.editionSource && EDITION_LABELS[form.editionSource]}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {choosing
                    ? editing
                      ? "挑一个要换过去的版本。"
                      : "没有你这一版，就自己填。"
                    : form.mode === "underWork"
                      ? form.workSource === "own"
                        ? "下面填的是你自己的版本。"
                        : "来自公共目录，它的资料只能看；下面填的是你自己的版本。"
                      : form.editionSource === "own"
                        ? "这是你填过的版本，资料照常能改；这里只填你自己这一份。"
                        : "来自公共目录，资料只能看不能改；这里只填你自己这一份。"}
                </p>
                <Link
                  href={searchLink}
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
              <>
                <VersionPicker
                  // 换了作品就重新挂载，卡片的加载状态从头来
                  key={form.workId}
                  workId={form.workId}
                  template={template}
                  // 从添加页进来时页面已经把版本读好了；后来在表单里另选的作品没有
                  editions={initial.workId === form.workId ? initial.editions : undefined}
                  // 编辑时挑的是要换过去的版本
                  onPick={editing ? repoint : pickEdition}
                  // 编辑时只是换到别的版本上，不在这里新填一个
                  onNew={editing ? undefined : (editions) => newVersion(editions.map(baseOf))}
                />
                {editing && (
                  <>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      换到形态不一样的版本上，照片和藏品这一层的字段按新形态重来。
                    </p>
                    <div>
                      <Button type="button" size="sm" variant="ghost" onClick={keepVersion}>
                        不换了
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}

            {form.mode === "existing" && editionStep && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
                <span className="min-w-0 flex-1">
                  用的是已经录过的版本
                  {editionSummary(template, form.edition) && (
                    <>
                      ：<span className="text-muted-foreground">{editionSummary(template, form.edition)}</span>
                    </>
                  )}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={pickAnother}>
                  {form.versionCount > 1 ? "换一个版本" : "没有我这一版，自己填"}
                </Button>
              </div>
            )}
            {form.mode === "underWork" && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                这是《{form.title}》下的新版本，和它别的版本不必一样。
              </p>
            )}
          </>
        ) : (
          <>
            {editing ? (
              // 编辑时标题是那样东西的名字：自己录的能改名，目录里的只能看。
              // 不出联想：从联想里点一个别的版本，那是另录一件，不是改这一件
              <Field
                label="标题"
                render={(id) => (
                  <Input
                    id={id}
                    value={form.title}
                    readOnly={form.workSource === "catalog"}
                    required
                    autoComplete="off"
                    onChange={(event) => changeTitle(event.target.value)}
                  />
                )}
              />
            ) : (
              <TitlePicker
                template={template}
                value={form.title}
                onChange={changeTitle}
                onPickEdition={pickEdition}
                onPickWork={pickWork}
              />
            )}

            {editing && form.workSource === "catalog" && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                《{form.title}》来自公共目录，它的信息由目录统一维护，这里只能改你自己记的这些。
              </p>
            )}
            {editing && form.workSource === "own" && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                《{form.title}》是你自己录的，基本信息可以改；改了，挂在它下面的别的藏品跟着变。
              </p>
            )}

            {/* 编辑时挂着版本：可以换成同一样东西下的别的版本 */}
            {editing && form.editionId && editionStep && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
                <span className="min-w-0 flex-1">
                  挂的是这个版本
                  {editionSummary(template, form.edition) && (
                    <>
                      ：<span className="text-muted-foreground">{editionSummary(template, form.edition)}</span>
                    </>
                  )}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={swapVersion}>
                  换成别的版本
                </Button>
              </div>
            )}

            {free && !editing && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                是书、唱片或者游戏？
                <Link
                  href={scanLink}
                  className="ml-1 rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  扫一下条码
                </Link>
                ，或者
                <Link
                  href={searchLink}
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

      {/* 明面上只有名字、入手日期、各层必填的字段（形态跟着它们，见 formatOnSurface），后面跟着照片和备注。挑版本的时候先不出 */}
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
          {formatOnSurface && formatField}
          {fieldInputs("edition", required.edition)}
          {fieldInputs("item", required.item)}
        </div>
      )}

      {!photosFirst && !choosing && photoSection}

      {/* 你手里这一份的事都写在这儿：价格、新旧、放在哪儿，想怎么写就怎么写，不再一项一项地填 */}
      {!choosing && (
        <Field
          label={defaultFieldLabel("notes")}
          error={errorFor("notes")}
          render={(id) => (
            <Textarea
              id={id}
              rows={3}
              placeholder="想记什么都可以，比如 多少钱买的、新旧、放在哪儿"
              value={form.common.notes}
              onChange={(event) => setCommon("notes", event.target.value)}
            />
          )}
        />
      )}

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
            {showWork && (inDetails.work.length > 0 || !workLocked) && (
              <Section title="基本信息">
                {inDetails.work.length > 0 && (
                  <FieldGrid>
                    {lockedInputs("work")}
                    {fieldInputs("work", optional.work)}
                  </FieldGrid>
                )}
                {/* 关联是作品自己的资料，表单里出了它的编辑器时才改得了：新建作品时，或者编辑自己录的作品时。
                    录入时选中自己录的东西，基本信息的字段能改，关联不动：表单里没有它的清单（见 form-state.ts 的 buildPayload） */}
                {!workLocked && (form.mode === "new" || editing) && (
                  <RelationEditor
                    relations={form.relations}
                    onChange={(relations) => set({ relations })}
                    excludeWorkId={editing ? form.workId : undefined}
                  />
                )}
              </Section>
            )}

            {/* 形态收在这里时（formatInDetails），这一组里有它，再加上带出来的和自建模板里选填的字段 */}
            {(formatInDetails || inDetails.edition.length > 0 || withBases) && (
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
                {/* 自己填版本时可以照着已有的版本填：选一个最接近的，它的资料预填进来（见 chooseBase） */}
                {withBases && (
                  <Field
                    label="照着哪一个填"
                    hint="它的资料先填进来，改哪儿留哪儿。一处都没改的话就用它，不再新建一个"
                    render={(id) => (
                      <NativeSelect
                        id={id}
                        value={form.baseId ?? ""}
                        onChange={(event) => chooseBase(event.target.value)}
                      >
                        <option value="">不照着，自己填</option>
                        {form.bases.map((base) => (
                          <option key={base.editionId} value={base.editionId}>
                            {baseLabel(base)}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  />
                )}
                <FieldGrid>
                  {formatInDetails && formatField}
                  {lockedInputs("edition")}
                  {fieldInputs("edition", optional.edition)}
                </FieldGrid>
              </Section>
            )}

            {/* 藏品层只有自己加的字段：自带的模板在藏品层没有字段，自由添加只有一个“条码” */}
            {optional.item.length > 0 && (
              <Section title="藏品">
                <FieldGrid>{fieldInputs("item", optional.item)}</FieldGrid>
              </Section>
            )}

            <Section title="盒子和标签">
              <FieldGrid>
                <Field
                  label="盒子"
                  error={errorFor("areaId")}
                  // 只有以前没装盒的旧藏品才会碰上“一个盒子都没有”
                  hint={areas.length === 0 ? "还没有盒子。先回首页新建一个，再来选。" : undefined}
                  render={(id) => (
                    <NativeSelect
                      id={id}
                      value={form.areaId}
                      onChange={(event) => set({ areaId: event.target.value })}
                    >
                      {/* 新录的藏品总是带着一个盒子进来；这项只给以前没装盒的旧藏品留着 */}
                      <option value="" disabled>
                        选一个盒子
                      </option>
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
              disabled={pending || uploading}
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
            disabled={pending || uploading || choosing}
          >
            {pending && <Loader2Icon className="animate-spin" />}
            {editing ? "保存修改" : "保存"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * 选中的作品或版本带出来的字段：标签和能填的字段一样，下面是一段带底色的文字，改不了。
 * 自己录的和从目录里选中的用的是同一套字段，只是一个是输入框，一个是这里。
 */
function LockedField({
  field,
  value,
  className,
}: {
  field: FieldDef;
  value: FieldValue;
  className?: string;
}) {
  return (
    <div
      data-slot="locked-field"
      data-field={field.key}
      className={cn("flex min-w-0 flex-col gap-2", className)}
    >
      <Label data-required={field.required ? "true" : undefined}>{field.label}</Label>
      <p className="min-h-10 rounded-xl bg-foreground/[0.04] px-3.5 py-2.5 leading-relaxed">
        {fieldValueLabel(field, value)}
      </p>
    </div>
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
