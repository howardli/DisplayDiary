"use client";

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
import type { FieldDef, TemplateDef } from "@/lib/templates/definition";
import { SUGGESTED_TAGS_MAX } from "@/lib/templates/fields";
import { layerFields } from "@/lib/templates/values";
import { ChipsInput } from "@/components/item-form/fields/chips-input";
import { LayerSection } from "./layer-section";
import { DefaultFieldsNote, TemplateBasics } from "./template-basics";
import { useTemplateDraft } from "./use-template-draft";

interface TemplateDialogProps {
  // 要改的模板。不给是新建
  template?: TemplateInfo;
  onClose: () => void;
  onSaved: (template: TemplateInfo) => void;
}

/**
 * 新建一个模板，或者改一个模板自己加的字段。名字、区分不区分实体和数字、各层的字段、常用标签，
 * 一次存好。
 *
 * 自带的模板只能往藏品上加字段，名字和形态是定死的，它自带的字段折在一行里只给人看。
 * 自己建的模板三层都能加。字段放在哪一组就记在哪一层，不用另外选。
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
    suggestedTags,
    setSuggestedTags,
    removed,
    error,
    pending,
    submit,
  } = draft;
  const isNew = !template;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        {/* 只在打开时才渲染，所以每次打开都是一份新的表单 */}
        <DialogHeader>
          <DialogTitle>{isNew ? "新建模板" : `${template.name}的字段`}</DialogTitle>
          <DialogDescription>
            模板决定录一件东西时要填什么，分基本信息、版本、藏品三组。名称、入手日期、失去日期、备注是每个
            模板都有的，不用加。
            {isNew && "想不出来的先空着，以后随时能加。"}
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {!builtIn && (
            <TemplateBasics
              name={name}
              setName={setName}
              hasFormat={hasFormat}
              setHasFormat={setHasFormat}
              isNew={isNew}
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
          </div>

          {removed > 0 && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              删掉了 {removed} 个字段。填过的内容不再显示，那些藏品下次保存时清掉。
            </p>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={pending || (!builtIn && name.trim() === "")}>
              {pending && <Loader2Icon className="animate-spin" />}
              保存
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
        ["藏品 · 实体", template.item.physical ?? []] as const,
        ["藏品 · 数字", template.item.digital ?? []] as const,
      ];
  // 版本层第一项固定是形态，它不在 template.edition 里，所以从 layerFields 取
  const groups: [string, FieldDef[]][] = ([
    ["基本信息", template.work],
    ["版本", layerFields(template, "edition")],
    ...item,
  ] as [string, FieldDef[]][]).filter(([, fields]) => fields.length > 0);
  const count = groups.reduce((sum, [, fields]) => sum + fields.length, 0);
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
    </details>
  );
}
