"use client";

// “更多信息”：选填的都收在这里——两个日期、盒子、标签、模板里选填的字段、关联、照着哪一个填、形态，
// 最后是从目录里带出来的资料（只能看的那几个，排成一张小字的小表）。
// 入口上用一行小字说说里面有什么，免得要点开才知道；里面填过的、写错的，收着的时候也写在入口上。
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { defaultFieldLabel } from "@/lib/templates/built-in";
import { FORMAT_FIELD, type Layer, type TemplateDef } from "@/lib/templates/definition";
import type { FieldValue } from "@/components/item-form/fields/values";
import type { ReactNode } from "react";
import { editionSummary } from "@/lib/templates/values";
import { suggestionsFor } from "@/lib/tags/suggestions";
import { DateField } from "@/components/item-form/fields/date-field";
import { Field, FieldGrid, FieldInputs, Group, LockedField, LockedFields } from "./form-bits";
import { TagInput } from "@/components/item-form/fields/tag-input";
import { NativeSelect } from "@/components/ui/native-select";
import { RelationEditor } from "@/components/item-form/work/editors";
import type { FormLayout } from "./form-layout";
import type { EditionBase, FormState } from "./form-state";

/** “照着哪一个填”的选项上写什么：版本的说明；自己填过的标一下，目录里的不标。 */
const baseLabel = (template: TemplateDef, base: EditionBase) =>
  `${editionSummary(template, base.attributes) || "版本"}${base.source === "own" ? "（你填的）" : ""}`;

/** 外壳：可以折叠的一块。开没开由外面记着，里面有几种情况会摊开一次（见 item-form.tsx）。 */
export function DetailsSection({
  open,
  onToggle,
  labels,
  errorInside,
  filled,
  children,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  // 入口上那一行小字：里面都有什么
  labels: string[];
  // 里面有没有写得不对的地方
  errorInside: boolean;
  // 里面已经填了几项
  filled: number;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="group border-t border-border pt-1"
    >
      <summary className="-mx-2 flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-2 py-2.5 text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-90" />
        <span className="shrink-0 font-medium">更多信息</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
          {labels.join("、")}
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
            : filled > 0
              ? `已填 ${filled} 项`
              : "选填"}
        </span>
      </summary>

      <div className="motion-safe:rise-in mt-2 flex flex-col gap-6 pb-1">{children}</div>
    </details>
  );
}

/**
 * “更多信息”的内容：日期和盒子、标签、基本信息（连同关联作品）、版本（连同形态和“照着哪一个填”）、
 * 藏品自己加的字段，最后是目录里带出来的资料。
 * 几样输入整包交过去（BodyProps），几个小节各取各的。日期和盒子在前：它们是每个模板都有的。
 */
interface BodyProps {
  form: FormState;
  template: TemplateDef;
  layout: FormLayout;
  // 编辑时，有几个藏品共用这个版本
  sharedEditionCount: number;
  areas: { id: string; name: string; path?: string }[];
  usedTags: string[];
  errorFor: (key: string) => string | undefined;
  formatField: ReactNode;
  set: (patch: Partial<FormState>) => void;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
  setCommon: (key: keyof FormState["common"], value: string) => void;
  chooseBase: (baseId: string) => void;
}

export function DetailsBody(props: BodyProps) {
  const { form, layout, errorFor, set, setLayer } = props;
  const { showWork, workLocked, optional, editsRelations } = layout;
  // 基本信息那一组：有能填的选填字段，或者有关联的编辑器时才出
  const basics = (showWork && !workLocked && optional.work.length > 0) || editsRelations;

  return (
    <>
      <FieldGrid>
        <Field
          label={defaultFieldLabel("acquiredAt")}
          render={(id) => (
            <DateField
              id={id}
              value={form.common.acquiredAt}
              onChange={(value) => props.setCommon("acquiredAt", value)}
            />
          )}
        />
        {/* 失去日期只在编辑时出：录的时候东西刚到手，谈不上失去 */}
        {layout.editing && (
          <Field
            label={defaultFieldLabel("lostAt")}
            hint="不再拥有它的那一天：卖了、送人了、丢了都算"
            render={(id) => (
              <DateField
                id={id}
                value={form.common.lostAt}
                onChange={(value) => props.setCommon("lostAt", value)}
              />
            )}
          />
        )}
        <Field
          label="盒子"
          error={errorFor("areaId")}
          // 只有以前没装盒的旧藏品才会碰上“一个盒子都没有”
          hint={props.areas.length === 0 ? "还没有盒子。先回首页新建一个，再来选。" : undefined}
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
              {props.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.path ?? area.name}
                </option>
              ))}
            </NativeSelect>
          )}
        />
      </FieldGrid>

      <TagInput
        value={form.tags}
        onChange={(tags) => set({ tags })}
        used={props.usedTags}
        suggestions={suggestionsFor(props.template.suggestedTags, props.usedTags)}
        error={errorFor("tags")}
      />

      {basics && (
        <Group title="基本信息">
          {showWork && !workLocked && (
            <FieldGrid>
              <FieldInputs
                layer="work"
                fields={optional.work}
                values={form.work}
                errorFor={errorFor}
                setLayer={setLayer}
              />
            </FieldGrid>
          )}
          {/* 关联是作品自己的资料，表单里出了它的编辑器时才改得了（见 layout 的 editsRelations）。
              编辑时不列自己 */}
          {editsRelations && (
            <RelationEditor
              relations={form.relations}
              onChange={(relations) => set({ relations })}
              excludeWorkId={layout.editing ? form.workId : undefined}
            />
          )}
        </Group>
      )}

      <EditionSection {...props} />

      {/* 藏品层只有自己加的字段：自带的模板和自由添加在藏品层都没有字段 */}
      {optional.item.length > 0 && (
        <Group title="藏品">
          <FieldGrid>
            <FieldInputs
              layer="item"
              fields={optional.item}
              values={form.item}
              errorFor={errorFor}
              setLayer={setLayer}
            />
          </FieldGrid>
        </Group>
      )}

      <CatalogData {...props} />
    </>
  );
}

/** 版本这一组：收在这里的形态（见 formatInDetails）、选填的字段；自己填版本时先选照着哪一个填。 */
function EditionSection(props: BodyProps) {
  const { form, template, layout, sharedEditionCount, errorFor, formatField, setLayer, chooseBase } = props;
  const { formatInDetails, formatLocked, optional, withBases } = layout;
  // 形态只能看时它排在下面的目录资料里，这一组里就只剩选填的字段和“照着哪一个填”
  if (!(withBases || optional.edition.length > 0 || (formatInDetails && !formatLocked))) return null;
  return (
    <Group
      title="版本"
      extra={
        layout.editing && sharedEditionCount > 1 ? (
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
                  {baseLabel(template, base)}
                </option>
              ))}
            </NativeSelect>
          )}
        />
      )}
      {/* 选中的目录版本带着形态时，形态只能看，和别的目录资料排在一块儿（见下面的 CatalogData） */}
      {(formatInDetails || optional.edition.length > 0) && (
        <FieldGrid>
          {formatInDetails && !layout.formatLocked && formatField}
          <FieldInputs
            layer="edition"
            fields={optional.edition}
            values={form.edition}
            errorFor={errorFor}
            setLayer={setLayer}
          />
        </FieldGrid>
      )}
    </Group>
  );
}

/**
 * 从目录里选中的作品和版本带着值的字段：资料是目录维护的，这里只能看。
 * 列成一张小字的两列小表，放在最后，不占地方；要的时候查得到，不要的时候看不见。
 */
function CatalogData({ form, layout }: BodyProps) {
  const { locked, formatLocked, formatInDetails, format } = layout;
  // 带出来的形态也可能是在这里出的那唯一一项（见 layoutOf 的 formatInDetails）
  if (locked.work.length === 0 && locked.edition.length === 0 && !(formatLocked && formatInDetails)) return null;
  return (
    <Group title="目录里的资料">
      <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {formatLocked && formatInDetails && <LockedField field={FORMAT_FIELD} value={format} />}
        <LockedFields fields={locked.work} values={form.work} />
        <LockedFields fields={locked.edition} values={form.edition} />
      </dl>
    </Group>
  );
}
