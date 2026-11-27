"use client";

import { useActionState, useId, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { cn } from "cn";
import { logout } from "@/app/login/actions";
import type { SaveState } from "@/app/items/actions";
import { mediaUrl } from "@/lib/media/url";
import {
  CATEGORIES,
  CATEGORY_LIST,
  FORMAT_KEY,
  FORMAT_LABELS,
  attrLabels,
  layerFields,
  type CategoryDef,
  type CategoryId,
  type Format,
  type Layer,
} from "@/lib/categories/registry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CustomAttributesEditor, RelationEditor } from "./editors";
import { FieldInput, NativeSelect, type FieldValue } from "./fields";
import {
  buildPayload,
  CURRENCIES,
  emptyState,
  toFormState,
  toFormValues,
  toMinorUnits,
  type FormInitial,
  type FormState,
} from "./form-state";
import { PhotoUploader } from "./photo-uploader";
import {
  TitlePicker,
  type EditionSuggestion,
  type WorkSuggestion,
} from "./title-picker";

interface ItemFormProps {
  action: (state: SaveState, formData: FormData) => Promise<SaveState>;
  initial: FormInitial;
  cancelHref: string;
  // 可以放进哪些展示区
  areas: { id: string; name: string }[];
  // 编辑时，有几个藏品共用这个版本
  sharedEditionCount?: number;
}

const isFormat = (value: unknown): value is Format =>
  value === "physical" || value === "digital";

/** 版本的简单说明，比如“PS5、Steam · 标准版”。 */
function editionSummary(category: CategoryDef, attributes: Record<string, unknown>) {
  return [
    ...category.badges.flatMap((key) => attrLabels(category, "edition", attributes, key)),
    ...category.subtitle.map((key) => attrLabels(category, "edition", attributes, key)),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 录入和编辑藏品共用的表单。
 * 类别决定有哪些字段，形态决定藏品层有哪些字段、收不收照片。
 */
export function ItemForm({
  action,
  initial,
  cancelHref,
  areas,
  sharedEditionCount = 0,
}: ItemFormProps) {
  const [form, setForm] = useState<FormState>(() => toFormState(initial));
  const [result, formAction, pending] = useActionState<SaveState, FormData>(action, {});

  const category = CATEGORIES[form.category];
  const format = isFormat(form.edition.format) ? form.edition.format : undefined;
  const digital = format === "digital";
  const editing = form.mode === "edit";
  // 来自公共目录的作品和版本不归这个空间，只能引用，不能改
  const sharedWork = editing && Boolean(initial.sharedWork);
  const sharedEdition = editing && Boolean(initial.sharedEdition);
  // 选用了已有版本，或者引用的是公共目录里的版本时，作品和版本都是现成的，不用再填
  const showEdition = category.hasEdition && form.mode !== "existing" && !sharedEdition;
  const showWork = category.hasEdition && (form.mode === "new" || (editing && !sharedWork));

  const set = (patch: Partial<FormState>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const setLayer = (layer: Layer, key: string, value: FieldValue) =>
    setForm((previous) => ({ ...previous, [layer]: { ...previous[layer], [key]: value } }));
  const setCommon = (key: keyof FormState["common"], value: string) =>
    setForm((previous) => ({ ...previous, common: { ...previous.common, [key]: value } }));
  const errorFor = (key: string) => result.fieldErrors?.[key];

  // ---------- 几种会牵动多处内容的操作 ----------

  const changeCategory = (next: CategoryId) => {
    if (editing) return;
    // 换了类别，字段全都不一样了，只留下标题、展示区和共通的信息
    setForm((previous) => ({
      ...emptyState(next),
      title: previous.title,
      areaId: previous.areaId,
      common: previous.common,
    }));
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

  // 选用已有版本：作品和版本的信息都从它那里来，照片重新开始
  const pickEdition = (edition: EditionSuggestion) =>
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
    });

  // 在已有作品下新增版本：作品是现成的，版本的字段重新填
  const pickWork = (work: WorkSuggestion) =>
    set({
      mode: "underWork",
      workId: work.workId,
      title: work.title,
      edition: form.edition[FORMAT_KEY] ? { [FORMAT_KEY]: form.edition[FORMAT_KEY] } : {},
      work: {},
      relations: [],
      photos: [],
      coverKey: null,
      editionCover: null,
      editionShared: false,
    });

  // 改了标题之后，原来选中的版本就对不上了，改回“新建”，已经填的内容保留
  const changeTitle = (title: string) =>
    set({
      title,
      mode: form.mode === "existing" || form.mode === "underWork" ? "new" : form.mode,
      editionId: undefined,
      workId: undefined,
      editionShared: false,
    });

  const priceInvalid =
    form.common.price.trim() !== "" &&
    toMinorUnits(form.common.price, form.common.currency) === undefined;
  const uploading = form.photos.some((photo) => photo.status === "uploading");
  const sessionExpired = result.error?.includes("登录状态已过期") ?? false;

  return (
    <form action={formAction} className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-32">
      {/* 表单的全部内容以 JSON 的形式放在这一个字段里提交 */}
      <input type="hidden" name="payload" value={JSON.stringify(buildPayload(form))} />

      <Section title="类别">
        <div role="radiogroup" aria-label="类别" className="flex flex-wrap gap-2">
          {CATEGORY_LIST.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={item.id === form.category}
              disabled={editing}
              onClick={() => changeCategory(item.id)}
              className={cn(
                "h-9 rounded-full border px-4 text-sm transition-[background-color,border-color,color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                item.id === form.category
                  ? "border-primary bg-primary text-primary-foreground disabled:opacity-100"
                  : "border-input text-muted-foreground hover:border-foreground/25 hover:text-foreground disabled:opacity-50",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </Section>

      {category.hasFormat && (
        <Section title="形态">
          <div
            role="radiogroup"
            aria-label="形态"
            className="inline-flex h-9 w-fit items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1"
          >
            {(["physical", "digital"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={format === value}
                onClick={() => changeFormat(value)}
                className={cn(
                  "h-7 rounded-full px-5 text-sm outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-3 focus-visible:ring-ring/50",
                  format === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {FORMAT_LABELS[value]}
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title={category.hasEdition ? "作品" : "名称"}>
        <TitlePicker
          category={category}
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

        {form.mode === "existing" && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
            <span className="min-w-0 flex-1">
              用的是已经录过的版本
              {editionSummary(category, form.edition) && (
                <>：<span className="text-muted-foreground">{editionSummary(category, form.edition)}</span></>
              )}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => set({ mode: "new", editionId: undefined, workId: undefined })}
            >
              改为新建版本
            </Button>
          </div>
        )}
        {form.mode === "underWork" && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            这是《{form.title}》下的新版本，下面的版本信息要重新填。
          </p>
        )}

        {showWork && category.work.length > 0 && (
          <Fields
            category={category}
            layer="work"
            values={form.work}
            errors={result.fieldErrors}
            onChange={(key, value) => setLayer("work", key, value)}
          />
        )}
        {showWork && (
          <RelationEditor
            relations={form.relations}
            onChange={(relations) => set({ relations })}
            excludeWorkId={editing ? form.workId : undefined}
          />
        )}
      </Section>

      {showEdition && (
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
          {category.edition.length > 0 ? (
            <Fields
              category={category}
              layer="edition"
              values={form.edition}
              format={format}
              errors={result.fieldErrors}
              onChange={(key, value) => setLayer("edition", key, value)}
            />
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">这个类别没有版本层的信息要填。</p>
            )}
        </Section>
      )}

      <Section title="藏品">
        <Fields
          category={category}
          layer="item"
          values={form.item}
          format={format}
          errors={result.fieldErrors}
          onChange={(key, value) => setLayer("item", key, value)}
        />
        {!category.hasEdition && (
          <CustomAttributesEditor
            rows={form.custom}
            onChange={(custom) => set({ custom })}
            errors={result.fieldErrors}
          />
        )}

        <div className="grid gap-x-6 gap-y-5 border-t border-border pt-6 sm:grid-cols-2">
          <Field
            label="入手日期"
            error={errorFor("acquiredAt")}
            render={(id) => (
              <Input
                id={id}
                type="date"
                value={form.common.acquiredAt}
                onChange={(event) => setCommon("acquiredAt", event.target.value)}
              />
            )}
          />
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
        </div>
      </Section>

      {category.hasEdition && digital && (sharedEdition || form.editionShared) ? (
        // 公共目录里的版本的封面不能换，只能看
        form.editionCover?.mediaId && (
          <Section title="封面">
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
      ) : category.hasEdition && digital ? (
        <Section title="封面">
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
      ) : (
        <Section title="照片">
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
        <div className="pointer-events-auto flex w-auto max-w-[min(100%,28rem)] items-center gap-2 rounded-full border border-border bg-popover/90 py-2 pr-2 pl-5 shadow-[0_18px_44px_-16px_rgba(0,0,0,0.55)] backdrop-blur-md">
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
            {uploading ? "照片还在上传…" : Object.keys(result.fieldErrors ?? {}).length > 0 ? "有必填项没填好，请检查上面标红的字段" : ""}
          </span>
          <Button type="button" variant="ghost" asChild>
            <Link href={cancelHref}>取消</Link>
          </Button>
          <Button type="submit" disabled={pending || uploading || priceInvalid}>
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
  className,
  render,
}: {
  label: string;
  error?: string;
  className?: string;
  // 接收控件的 id，把它交给里面的 input 或者 select
  render: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {render(id)}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** 某一层的全部字段。形态字段单独选，这里不重复画。 */
function Fields({
  category,
  layer,
  values,
  format,
  errors,
  onChange,
}: {
  category: CategoryDef;
  layer: Layer;
  values: Record<string, FieldValue>;
  format?: Format;
  // 键是“层.字段名”的错误信息
  errors?: Record<string, string>;
  onChange: (key: string, value: FieldValue) => void;
}) {
  const fields = layerFields(category, layer, format).filter((field) => field.key !== FORMAT_KEY);
  if (fields.length === 0) {
    return <p className="text-sm text-muted-foreground">这一层没有要填的信息。</p>;
  }
  return (
    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      {fields.map((field) => (
        <FieldInput
          key={field.key}
          field={field}
          value={values[field.key]}
          error={errors?.[`${layer}.${field.key}`]}
          onChange={(value) => onChange(field.key, value)}
        />
      ))}
    </div>
  );
}
