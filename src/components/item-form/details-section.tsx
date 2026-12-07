"use client";

// “更多信息”：选填的都收在这里。入口上用一行小字说说里面有什么，免得要先点开才知道；里面填过的、写错的，收着的时候也写在入口上。
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { TagInput } from "@/components/item-form/fields/tag-input";
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import type { FieldValue } from "@/components/item-form/fields/field-input";
import type { ReactNode } from "react";
import { editionSummary } from "@/lib/templates/values";
import { suggestionsFor } from "@/lib/tags/suggestions";
import { Field, FieldGrid, FieldInputs, LockedFields, Section } from "./form-bits";
import { NativeSelect } from "@/components/ui/native-select";
import { RelationEditor } from "@/components/item-form/work/editors";
import type { FormLayout } from "./form-layout";
import type { EditionBase, FormState } from "./form-state";

/** “照着哪一个填”的选项上写什么：版本的说明；自己填过的标一下，目录里的不标。 */
const baseLabel = (template: TemplateDef, base: EditionBase) =>
  `${editionSummary(template, base.attributes) || "版本"}${base.source === "own" ? "（你填的）" : ""}`;

/** 外壳：可以折叠的一块。开没开由外面记着，里面有几处会摊开一次（见 item-form.tsx）。 */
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
      className="group rounded-2xl border border-border px-4 py-3"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-90" />
        <span className="shrink-0 font-medium">更多信息</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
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

      <div className="mt-4 flex flex-col gap-8 border-t border-border pt-6">
        {children}
      </div>
    </details>
  );
}

/** 内容：基本信息（连同关联作品）、版本（连同形态和“照着哪一个填”）、藏品自己加的字段、盒子和标签。 */
/** DetailsBody 的几样输入。里面分成几块，整包交过去。 */
interface BodyProps {
  form: FormState;
  template: TemplateDef;
  layout: FormLayout;
  editing: boolean;
  // 编辑时，有几个藏品共用这个版本
  sharedEditionCount: number;
  areas: { id: string; name: string }[];
  usedTags: string[];
  errorFor: (key: string) => string | undefined;
  formatField: ReactNode;
  set: (patch: Partial<FormState>) => void;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
  chooseBase: (baseId: string) => void;
}

export function DetailsBody(props: BodyProps) {
  const { form, layout, editing, errorFor, set, setLayer } = props;
  const { showWork, workLocked, inDetails, optional } = layout;
  return (
    <>
      {showWork && (inDetails.work.length > 0 || !workLocked) && (
        <Section title="基本信息">
          {inDetails.work.length > 0 && (
            <FieldGrid>
              <LockedFields fields={layout.locked.work} values={form.work} />
              <FieldInputs
                layer="work"
                fields={optional.work}
                values={form.work}
                errorFor={errorFor}
                setLayer={setLayer}
              />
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

      <EditionSection {...props} />


      {/* 藏品层只有自己加的字段：自带的模板和自由添加在藏品层都没有字段 */}
      {optional.item.length > 0 && (
        <Section title="藏品">
          <FieldGrid><FieldInputs
            layer="item"
            fields={optional.item}
            values={form.item}
            errorFor={errorFor}
            setLayer={setLayer}
          /></FieldGrid>
        </Section>
      )}

      <BoxAndTags {...props} />
    </>
  );
}

/** 版本这一组：收在这里的形态（见 formatInDetails）、带出来的和自建模板里选填的字段；自己填版本时先选照着哪一个填。 */
function EditionSection(props: BodyProps) {
  const { form, template, layout, editing, sharedEditionCount, errorFor, formatField, setLayer, chooseBase } = props;
  const { formatInDetails, inDetails, optional, editionStep } = layout;
  // 开始自己填版本、而有能照着填的版本时，“照着哪一个填”的选项在里面
  const withBases = editionStep && form.mode === "underWork" && form.bases.length > 0;
  return (
    <>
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
                    {baseLabel(template, base)}
                  </option>
                ))}
              </NativeSelect>
            )}
          />
        )}
        <FieldGrid>
          {formatInDetails && formatField}
          <LockedFields fields={layout.locked.edition} values={form.edition} />
          <FieldInputs
              layer="edition"
              fields={optional.edition}
              values={form.edition}
              errorFor={errorFor}
              setLayer={setLayer}
            />
        </FieldGrid>
      </Section>
    )}
    </>
  );
}

/** 盒子和标签这一组。 */
function BoxAndTags(props: BodyProps) {
  const { form, template, areas, usedTags, errorFor, set } = props;
  return (
    <>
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
            suggestions={suggestionsFor(template.suggestedTags, usedTags)}
            error={errorFor("tags")}
          />
        </div>
      </FieldGrid>
    </>
  );
}
