"use client";

import { useEffect, useRef } from "react";
import { Loader2Icon } from "lucide-react";
import type { TemplateInfo } from "@/lib/templates/model";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { slotShape } from "@/lib/images/layout";
import { FORMAT_FIELD, type FieldDef, type TemplateDef } from "@/lib/templates/definition";
import { SUGGESTED_TAGS_MAX } from "@/lib/templates/fields";
import { ChipsInput } from "@/components/item-form/fields/chips-input";
import { LayerSection } from "./layer-section";
import { DefaultFieldsNote, TemplateBasics } from "./template-basics";
import { useTemplateDraft, type SavedFields } from "./use-template-draft";

interface TemplateDialogProps {
  // 要改的那个类别用的模板。不给是新建类别
  template?: TemplateInfo;
  onClose: () => void;
  onSaved: (saved: SavedFields) => void;
}

/**
 * 一个类别的字段。新建类别时它就是“新建类别”的表单：起个名字，想加字段就在这儿加，点“新建”，
 * 模板跟着类别一起建好（一个类别一个模板）。以后从“管理类别”里点“字段”来改：没有名字那一栏，其余一样。
 *
 * 内置的类别（书籍、唱片、游戏）只能往藏品上加字段，形态是定死的，它自带的字段折在一块里只给人看。
 * 自己建的类别三层都能加。字段放在哪一组就记在哪一层，不用另外选。
 */
export function TemplateDialog({ template, onClose, onSaved }: TemplateDialogProps) {
  const draft = useTemplateDraft(template, onSaved);
  const {
    builtIn,
    layers,
    name,
    setName,
    hasFormat,
    setHasFormat,
    slot,
    setSlot,
    suggestedTags,
    setSuggestedTags,
    removed,
    error,
    pending,
    submit,
  } = draft;
  const creating = !template;

  // 中间那一块自己滚（见下面）。交上去没过关时把第一处没填好的那一行滚到看得见的地方，焦点也挪过去：
  // 不然手机上它常在按钮后面，只看见输入框红了，看不见底下写的原因
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (draft.rejected === 0) return;
    const row = scroller.current?.querySelector<HTMLElement>("[data-invalid]");
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.querySelector<HTMLElement>("input, select, button")?.focus({ preventScroll: true });
  }, [draft.rejected]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* 表头和最下面那一排按钮留在原处，中间的内容自己滚：表单再长，“新建”也一伸手就够得着 */}
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-xl">
        {/* 只在打开时才渲染，所以每次打开都是一份新的表单 */}
        <DialogHeader>
          <DialogTitle>{creating ? "新建类别" : `${template.name}的字段`}</DialogTitle>
          <DialogDescription>
            {creating
              ? "起个名字就能用。字段决定录一件东西时要填什么，分基本信息、版本、藏品三组，想不出来的先空着，以后随时能加。"
              : builtIn
                ? "字段决定录一件东西时要填什么。内置的类别只能往藏品上加，自带的字段不能改。"
                : "字段决定录一件东西时要填什么，分基本信息、版本、藏品三组。"}
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div
            ref={scroller}
            className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain pr-1"
          >
            {!builtIn && (
              <TemplateBasics
                creating={creating}
                name={name}
                setName={setName}
                hasFormat={hasFormat}
                setHasFormat={setHasFormat}
                slot={slot}
                setSlot={setSlot}
              />
            )}

            <DefaultFieldsNote />

            {builtIn && <BuiltInFields template={builtIn} />}

            {layers.map((layer) => (
              <LayerSection key={layer} layer={layer} draft={draft} />
            ))}

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium">常用标签</span>
              <ChipsInput
                aria-label="常用标签"
                value={suggestedTags}
                onChange={setSuggestedTags}
                placeholder="打标签时点一下就能加上的，回车添加"
                max={SUGGESTED_TAGS_MAX}
              />
              {/* 内置的几个常用标签写在代码里（见 built-in.ts），不在这个框里；说一声，免得以为没有、再填一遍 */}
              {builtIn && builtIn.suggestedTags.length > 0 && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {builtIn.suggestedTags.join("、")}是自带的，不用加；这里加的是另外的
                </p>
              )}
            </div>

            {removed > 0 && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                删掉了 {removed} 个字段。填过的内容不再显示，那些藏品下次保存时清掉。
              </p>
            )}

            {/* 内容比这一块长时，底边淡出去：看得出下面还有，接着往下滚。
                滚到头时它落在内容的后面，不遮着什么；内容不长时和底色一样，看不见 */}
            <div
              aria-hidden="true"
              className="pointer-events-none sticky bottom-0 -mt-4 h-8 w-full shrink-0 bg-gradient-to-t from-popover to-transparent"
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={pending || (creating && name.trim() === "")}>
              {pending && <Loader2Icon className="animate-spin" />}
              {creating ? "新建" : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 自带的那部分字段，折在一起只给人看。没有字段的那一层不列。
 * 自己录的时候这些都是选填的；从目录里选中时，它们带着值出现，只能看不能改。
 */
function BuiltInFields({ template }: { template: TemplateDef }) {
  const item = Array.isArray(template.item)
    ? [["藏品", template.item] as const]
    : [
        ...(template.hasFormat ? [["藏品", [FORMAT_FIELD]] as const] : []),
        ["藏品 · 实体", template.item.physical ?? []] as const,
        ["藏品 · 数字", template.item.digital ?? []] as const,
      ];
  const groups: [string, FieldDef[]][] = ([
    ["基本信息", template.work],
    ["版本", template.edition],
    ...item,
  ] as [string, FieldDef[]][]).filter(([, fields]) => fields.length > 0);
  const count = groups.reduce((sum, [, fields]) => sum + fields.length, 0);
  const byline = template.byline
    ?.map((key) => template.work.find((field) => field.key === key)?.label)
    .filter(Boolean)
    .join("、");
  return (
    <details className="rounded-2xl border border-border px-4 py-3">
      <summary className="cursor-pointer text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        自带的 {count} 个字段，不能改
      </summary>
      <dl className="mt-3 flex flex-col gap-1.5 text-sm">
        {groups.map(([title, fields]) => (
          <div key={title} className="flex gap-3">
            <dt className="w-20 shrink-0 text-muted-foreground">{title}</dt>
            <dd className="min-w-0 leading-relaxed">{fields.map((field) => field.label).join("、")}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        自己录的时候这些都是选填的。从目录里选中时，它们带着值出现，只能看，不能改。
      </p>
      {/* 自己建的类别能在对话框里挑的两样，预制的写在自己的定义里：说一声是怎么定的，省得以为没有 */}
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        封面的形状是 {slotShape(template.slot).size}
        {byline && `，卡片上标题下先写“${byline}”`}，也是定死的。
      </p>
    </details>
  );
}
