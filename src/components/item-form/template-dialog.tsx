"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { saveTemplateAction } from "@/app/templates/actions";
import {
  FIELD_KIND_LABELS,
  FIELD_LABEL_MAX,
  LAYER_LABELS,
  OPTION_MAX,
  SUGGESTED_TAGS_MAX,
  TEMPLATE_NAME_MAX,
  checkFields,
  isChoice,
  type OwnFieldDraft,
} from "@/lib/templates/fields";
import type { TemplateInfo } from "@/lib/templates/model";
import {
  DEFAULT_FIELDS,
  builtInTemplate,
  layerFields,
  type FieldDef,
  type FieldKind,
  type Format,
  type Layer,
  type TemplateDef,
} from "@/lib/templates/registry";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { field as fieldClass } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { NativeSelect } from "./fields";

const KINDS = Object.keys(FIELD_KIND_LABELS) as FieldKind[];

// 每一层上面的一句说明
const LAYER_HINTS: Record<Layer, string> = {
  work: "这一款本身的资料，同一个作品的各个版本共用",
  edition: "同一个作品的不同发行，比如再版、复刻",
  item: "你手里的这一个",
};

// 自带的模板连着公共目录，作品和版本不能动，只能往藏品上加字段
const layersOf = (template: TemplateInfo | undefined): Layer[] =>
  template?.builtIn ? ["item"] : ["work", "edition", "item"];

/** 表单里的一行。uid 只给界面认行用：挪动、删掉别的行之后，输入框里的内容不会串行 */
type Row = OwnFieldDraft & { uid: string };

const newField = (layer: Layer): Row => ({
  uid: crypto.randomUUID(),
  layer,
  label: "",
  kind: "text",
  required: false,
  options: [],
  format: undefined,
});

const rowOf = (field: OwnFieldDraft): Row => ({ ...field, uid: field.key ?? crypto.randomUUID() });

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
  const isNew = !template;
  // 自带的那个部分，没有就是自己建的模板
  const builtIn = template?.builtIn ? builtInTemplate(template.id) : undefined;
  const [name, setName] = useState(template?.name ?? "");
  const [hasFormat, setHasFormat] = useState(template?.hasFormat ?? false);
  const [fields, setFields] = useState<Row[]>(() => (template?.fields ?? []).map(rowOf));
  const [suggestedTags, setSuggestedTags] = useState<string[]>(template?.suggestedTags ?? []);
  const [error, setError] = useState<string | null>(null);
  // 键是“第几个字段.哪一项”，和服务器那边一致
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const layers = layersOf(template);
  // 这次删掉了几个存过的字段：要提醒一声，填过的内容会跟着不见
  const removed = (template?.fields ?? []).filter(
    (field) => !fields.some((row) => row.key === field.key),
  ).length;
  // 服务器和本地查出来的错误是“第几个字段.哪一项”，这里挑出某一行自己的
  const errorsAt = (index: number): Record<string, string> | undefined => {
    const prefix = `${index}.`;
    const own = Object.entries(fieldErrors).filter(([key]) => key.startsWith(prefix));
    if (own.length === 0) return undefined;
    return Object.fromEntries(own.map(([key, message]) => [key.slice(prefix.length), message]));
  };

  const update = (index: number, change: Partial<Row>) => {
    // 内容一改，原来指出的错就对不上号了
    setFieldErrors({});
    setFields((list) => list.map((field, i) => (i === index ? { ...field, ...change } : field)));
  };
  const remove = (index: number) => {
    setFieldErrors({});
    setFields((list) => list.filter((_, i) => i !== index));
  };
  const add = (layer: Layer) => setFields((list) => [...list, newField(layer)]);
  // 只在同一层里面挪：字段记在哪一层是由它在哪一组决定的
  const move = (index: number, direction: -1 | 1) => {
    setFieldErrors({});
    setFields((list) => {
      const layer = list[index].layer;
      const siblings = list.flatMap((field, i) => (field.layer === layer ? i : []));
      const from = siblings.indexOf(index);
      const to = siblings[from + direction];
      if (to === undefined) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  };
  const canMove = (index: number, direction: -1 | 1) => {
    const layer = fields[index].layer;
    const siblings = fields.flatMap((field, i) => (field.layer === layer ? i : []));
    return siblings[siblings.indexOf(index) + direction] !== undefined;
  };

  const submit = async () => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    const input = {
      id: template?.id,
      name,
      hasFormat: builtIn ? builtIn.hasFormat : hasFormat,
      // 点了“加一个字段”又什么都没填的行不算数
      fields: fields
        .filter((row) => row.key || row.label.trim() !== "" || row.options.length > 0)
        // uid 只是界面里认行用的，不交给服务器
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 就是为了把它去掉
        .map(({ uid, ...field }) => field),
      suggestedTags,
    };
    try {
      // 先在这里按同一套规则查一遍，错了马上指出来；服务器还会再查一遍
      const local = checkFields(input, { builtIn, previous: template?.fields });
      if (!local.ok) {
        setFieldErrors(local.errors);
        return;
      }
      const result = await saveTemplateAction(input);
      if (result.ok) onSaved(result.template);
      else {
        setError(result.error ?? "没有保存成功，请稍后再试");
        setFieldErrors(result.fieldErrors ?? {});
      }
    } catch (error) {
      console.error("模板没有保存成功", error);
      setError("没有保存成功，请稍后再试");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        {/* 只在打开时才渲染，所以每次打开都是一份新的表单 */}
        <DialogHeader>
          <DialogTitle>{isNew ? "新建模板" : `${template.name}的字段`}</DialogTitle>
          <DialogDescription>
            模板决定录一件东西时要填什么，分作品、版本、藏品三层。名称、入手日期、失去日期、备注是每个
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
            <div className="flex flex-col gap-2">
              <Label htmlFor="template-name">名字</Label>
              <Input
                id="template-name"
                value={name}
                maxLength={TEMPLATE_NAME_MAX}
                autoFocus={isNew}
                required
                placeholder="比如 手办、电影"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          )}

          {!builtIn && (
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] font-medium">区分实体和数字</span>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  开了之后版本多一项“形态”，藏品层的字段可以只给实体或只给数字用。
                  录过东西之后就不能再改了
                </span>
              </span>
              <Switch
                checked={hasFormat}
                // 已经有按这个模板记的版本之后不能再改：要知道得查数据库，所以交给服务器拦
                onCheckedChange={setHasFormat}
              />
            </label>
          )}

          {/* 每个模板都有这三个。它们记在藏品自己身上，不在下面各层的字段清单里，所以删不掉也改不了。
              不用 section：下面每一层才是一个 section */}
          <div className="flex flex-col gap-1 rounded-2xl border border-border px-4 py-3">
            <h3 className="text-[13px] font-medium">默认字段</h3>
            <p className="text-sm">{DEFAULT_FIELDS.map((field) => field.label).join("、")}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              每个模板都有，不用加，也删不掉、改不了。名称必填，是这件东西叫什么（从目录里选的就是作品的名字）；
              两个日期选填，从面板上选，可以只选到年或者年月。失去日期录入的时候不出，编辑的时候才补。
              备注随便写，你手里这一份的价格、新旧、放在哪儿都写在它里面。
            </p>
          </div>

          {builtIn && <BuiltInFields template={builtIn} />}

          {layers.map((layer) => {
            const rows = fields.flatMap((field, index) => (field.layer === layer ? [index] : []));
            const hint =
              layer === "edition" && fields.every((field) => field.layer !== "edition")
                ? "还没有字段。空着时每件藏品归到一个默认版本，录入时不用管这一层"
                : undefined;
            return (
              <section key={layer} className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-[13px] font-medium">{LAYER_LABELS[layer]}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {LAYER_HINTS[layer]}
                    {layer === "edition" && hasFormat && "。第一项固定是“形态”，不用加"}
                    {layer === "item" && hasFormat && "。可以按形态分开用"}
                  </p>
                  {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
                </div>

                {rows.map((index) => (
                  <FieldRow
                    key={fields[index].uid}
                    field={fields[index]}
                    error={errorsAt(index)}
                    // 存过的字段类型不能再改
                    lockKind={Boolean(fields[index].key)}
                    hasFormat={hasFormat}
                    canUp={canMove(index, -1)}
                    canDown={canMove(index, 1)}
                    onChange={(change) => update(index, change)}
                    onMove={(direction) => move(index, direction)}
                    onRemove={() => remove(index)}
                  />
                ))}

                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => add(layer)}
                    disabled={fields.length >= 30}
                  >
                    <PlusIcon /> 加一个字段
                  </Button>
                </div>
              </section>
            );
          })}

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
 * 自己录的时候这些都是选填的；从目录里选中作品和版本时，它们带着值出现，只能看不能改。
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
    ["作品", template.work],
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
        自己录的时候这些都是选填的。从目录里选中作品和版本时，它们带着值出现，只能看，不能改。
      </p>
    </details>
  );
}

interface FieldRowProps {
  field: OwnFieldDraft;
  error?: Record<string, string>;
  lockKind: boolean;
  hasFormat: boolean;
  canUp: boolean;
  canDown: boolean;
  onChange: (change: Partial<OwnFieldDraft>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

// 一行一个字段：名称、类型、必不必填；单选多选还有候选项；区分形态的模板里，藏品层的字段还能只给一种形态用。
function FieldRow({
  field,
  error,
  lockKind,
  hasFormat,
  canUp,
  canDown,
  onChange,
  onMove,
  onRemove,
}: FieldRowProps) {
  const labelError = error?.label;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="字段的名称"
          placeholder="字段的名称"
          value={field.label}
          maxLength={FIELD_LABEL_MAX}
          aria-invalid={Boolean(labelError)}
          className="min-w-32 flex-1"
          onChange={(event) => onChange({ label: event.target.value })}
        />
        <NativeSelect
          aria-label="字段的类型"
          value={field.kind}
          disabled={lockKind}
          title={lockKind ? "类型存过之后就不能改了，要换就删了重新加" : undefined}
          className="w-auto"
          onChange={(event) => {
            const kind = event.target.value as FieldKind;
            // 候选项只对单选和多选有意义，换成别的类型就丢掉
            onChange(isChoice({ kind }) ? { kind } : { kind, options: [] });
          }}
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {FIELD_KIND_LABELS[kind]}
            </option>
          ))}
        </NativeSelect>
        <label className="flex h-10 cursor-pointer items-center gap-1.5 text-sm">
          <Checkbox
            checked={field.required}
            onCheckedChange={(checked) => onChange({ required: checked === true })}
          />
          必填
        </label>
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="往上挪"
            disabled={!canUp}
            onClick={() => onMove(-1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="往下挪"
            disabled={!canDown}
            onClick={() => onMove(1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="删掉这个字段"
            onClick={onRemove}
          >
            <XIcon />
          </Button>
        </div>
      </div>

      {isChoice(field) && (
        <ChipsInput
          aria-label="候选项"
          value={field.options}
          onChange={(options) => onChange({ options })}
          placeholder="候选项，输入后回车添加"
          max={50}
        />
      )}

      {field.layer === "item" && hasFormat && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">用于</span>
          <NativeSelect
            aria-label="用于哪种形态"
            value={field.format ?? ""}
            className="w-auto"
            onChange={(event) =>
              onChange({ format: (event.target.value || undefined) as Format | undefined })
            }
          >
            <option value="">实体和数字</option>
            <option value="physical">只有实体</option>
            <option value="digital">只有数字</option>
          </NativeSelect>
        </div>
      )}

      {error?.options && <p className="text-xs text-destructive">{error.options}</p>}
      {error?.label && <p className="text-xs text-destructive">{error.label}</p>}
      {error?.kind && <p className="text-xs text-destructive">{error.kind}</p>}
      {error?.layer && <p className="text-xs text-destructive">{error.layer}</p>}
    </div>
  );
}

/** 一串可以随便加、随便删的短文字，回车或逗号添加，退格删最后一项。 */
function ChipsInput({
  value,
  onChange,
  placeholder,
  max,
  "aria-label": label,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max: number;
  "aria-label": string;
}) {
  const [draft, setDraft] = useState("");

  // 一次贴进来好几个也可以，逗号分隔
  const add = (raw: string) => {
    const parts = raw
      .split(/[,，]/)
      .map((part) => part.trim())
      .filter((part) => part !== "" && part.length <= OPTION_MAX);
    const next = [...value];
    for (const part of parts) {
      if (next.length >= max) break;
      if (!next.includes(part)) next.push(part);
    }
    onChange(next);
  };

  return (
    <div
      className={cn(
        "flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl px-2 py-1.5",
        fieldClass,
      )}
    >
      {value.map((item) => (
        <span
          key={item}
          className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-foreground/[0.06] pr-1 pl-3 text-sm"
        >
          <span className="truncate">{item}</span>
          <button
            type="button"
            aria-label={`去掉“${item}”`}
            className="rounded-full p-0.5 hover:bg-background"
            onClick={() => onChange(value.filter((other) => other !== item))}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <input
        aria-label={label}
        value={draft}
        placeholder={value.length === 0 ? placeholder : undefined}
        autoComplete="off"
        disabled={value.length >= max}
        className="h-7 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/80"
        onChange={(event) => {
          // 输入逗号就当一项的结束
          if (/[,，]/.test(event.target.value)) {
            add(event.target.value);
            setDraft("");
          } else setDraft(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(draft);
            setDraft("");
          } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
      />
    </div>
  );
}
