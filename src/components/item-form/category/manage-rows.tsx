"use client";

// “管理类别和模板”里的两行：一个类别一行（改名、上下挪、藏起来、删除），一个模板一行（改字段、删除）。
// 见 category-dialogs.tsx 的 ManageDialog。
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { cn } from "cn";
import {
  deleteCategoryAction,
  renameCategoryAction,
  setCategoryHiddenAction,
} from "@/lib/categories/actions";
import { deleteTemplateAction } from "@/lib/templates/actions";
import {
  CATEGORY_NAME_MAX,
  isBuiltInCategory,
  type CategoryInfo,
} from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CategoryActions, Outcome } from "./use-manage-categories";

/** 行内改名的小表单，提交保存或取消。 */
function RenameInlineForm({
  name,
  onChange,
  onSave,
  onCancel,
}: {
  name: string;
  onChange: (name: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <Input
        aria-label="新的名字"
        value={name}
        maxLength={CATEGORY_NAME_MAX}
        autoFocus
        className="min-w-0 flex-1"
        onChange={(event) => onChange(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={name.trim() === ""}>
        保存
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        取消
      </Button>
    </form>
  );
}

/** 类别行和模板行共用的两步删除确认：点垃圾桶后展开“确认删除 / 取消”。 */
function DeleteControl({
  ariaLabel,
  confirming,
  disabled,
  onStart,
  onConfirm,
  onCancel,
}: {
  ariaLabel: string;
  confirming: boolean;
  disabled: boolean;
  onStart: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (confirming) {
    return (
      <>
        <Button type="button" size="xs" variant="destructive" disabled={disabled} onClick={onConfirm}>
          确认删除
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onCancel}>
          取消
        </Button>
      </>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onStart}
    >
      <Trash2Icon />
    </Button>
  );
}

/** 清单里的一个类别。 */
export function CategoryRow({
  item,
  index,
  categories,
  actions,
  onCategoriesChange,
}: {
  item: CategoryInfo;
  index: number;
  // 整个清单：最下面那个没有“往下挪”，删除时从里面拿掉自己
  categories: CategoryInfo[];
  actions: CategoryActions;
  onCategoriesChange: (next: CategoryInfo[]) => void;
}) {
  const { busy, renaming, setRenaming, confirming, setConfirming, run, replace, move } = actions;
  const disabled = busy !== null;
  // 清单里有自建类别时，内置行右边补两颗等宽空位，让上移、下移、隐藏三颗按钮整列对齐
  const hasCustom = categories.some((entry) => !isBuiltInCategory(entry.id));

  return (
    <li className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 transition-colors hover:bg-muted/60">
      {renaming?.id === item.id ? (
        <RenameInlineForm
          name={renaming.name}
          onChange={(name) => setRenaming({ id: item.id, name })}
          onCancel={() => setRenaming(null)}
          onSave={() => {
            const nextName = renaming.name;
            void run(item.id, async () => {
              const result = await renameCategoryAction(item.id, nextName);
              if (result.ok) {
                replace(result.category);
                setRenaming(null);
              }
              return result;
            });
          }}
        />
      ) : (
        <>
          <span className={cn("min-w-0 flex-1 truncate text-sm", item.hidden && "text-muted-foreground")}>
            {item.name}
            {item.hidden && <span className="ml-2 text-xs text-muted-foreground">已隐藏</span>}
          </span>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`往上挪“${item.name}”`}
            disabled={index === 0 || disabled}
            onClick={() => move(item.id, -1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`往下挪“${item.name}”`}
            disabled={index === categories.length - 1 || disabled}
            onClick={() => move(item.id, 1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={item.hidden ? `把“${item.name}”放出来` : `把“${item.name}”藏起来`}
            disabled={disabled}
            onClick={() =>
              run(item.id, async () => {
                const result = await setCategoryHiddenAction(item.id, !item.hidden);
                if (result.ok) replace(result.category);
                return result;
              })
            }
          >
            {item.hidden ? <EyeIcon /> : <EyeOffIcon />}
          </Button>

          {!isBuiltInCategory(item.id) ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`给“${item.name}”改名`}
                disabled={disabled}
                onClick={() => setRenaming({ id: item.id, name: item.name })}
              >
                <PencilIcon />
              </Button>
              <DeleteControl
                ariaLabel={`删除“${item.name}”`}
                confirming={confirming === item.id}
                disabled={disabled}
                onStart={() => setConfirming(item.id)}
                onCancel={() => setConfirming(null)}
                onConfirm={() =>
                  void run(item.id, async () => {
                    const result = await deleteCategoryAction(item.id);
                    if (result.ok) {
                      onCategoriesChange(categories.filter((other) => other.id !== item.id));
                      setConfirming(null);
                    }
                    return result;
                  })
                }
              />
            </>
          ) : hasCustom ? (
            <>
              <span aria-hidden="true" className="size-7 shrink-0" />
              <span aria-hidden="true" className="size-7 shrink-0" />
            </>
          ) : null}
        </>
      )}
    </li>
  );
}

/** 清单里的一个模板。 */
export function TemplateRow({
  template,
  using,
  templates,
  onTemplatesChange,
  onEditTemplate,
  actions,
}: {
  template: TemplateInfo;
  // 有几个类别在用它
  using: number;
  templates: TemplateInfo[];
  onTemplatesChange: (next: TemplateInfo[]) => void;
  onEditTemplate: (target: TemplateInfo | "new") => void;
  actions: CategoryActions;
}) {
  const { busy, confirming, setConfirming, run } = actions;
  // 清单里有自建模板时，自带模板右边补一颗等宽空位，让“字段”按钮整列对齐
  const hasCustom = templates.some((entry) => !entry.builtIn);

  // 删掉一个模板。删不掉的原因由服务器给出，显示在弹窗底下
  const removeTemplate = () =>
    void run(template.id, async (): Promise<Outcome> => {
      const result = await deleteTemplateAction(template.id);
      if (result.ok) {
        onTemplatesChange(templates.filter((item) => item.id !== template.id));
        setConfirming(null);
        return { ok: true };
      }
      return { ok: false, error: result.error ?? "没有删掉，请稍后再试" };
    });

  return (
    <li className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 transition-colors hover:bg-muted/60">
      <span className="min-w-0 flex-1 truncate text-sm">
        {template.name}
        <span className="ml-2 text-xs text-muted-foreground">
          {template.builtIn ? "自带" : "自建"}
          {using > 0 && ` · ${using} 个类别在用`}
        </span>
      </span>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={busy !== null}
        onClick={() => onEditTemplate(template)}
      >
        字段
      </Button>
      {!template.builtIn ? (
        <DeleteControl
          ariaLabel={`删除模板“${template.name}”`}
          confirming={confirming === template.id}
          disabled={busy !== null}
          onStart={() => setConfirming(template.id)}
          onCancel={() => setConfirming(null)}
          onConfirm={removeTemplate}
        />
      ) : hasCustom ? (
        <span aria-hidden="true" className="size-7 shrink-0" />
      ) : null}
    </li>
  );
}
