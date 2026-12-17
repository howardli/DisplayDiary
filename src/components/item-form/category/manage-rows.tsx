"use client";

// “管理类别”里的清单：一个类别一行（改字段、改名、上下挪、藏起来、删除）。见 category-dialogs.tsx 的 ManageDialog。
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
import { CATEGORY_NAME_MAX, type CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CategoryActions } from "./use-manage-categories";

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

/** 两步删除确认：点垃圾桶后展开“确认删除 / 取消”。 */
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

/**
 * 清单里的一个类别。右边从左到右：字段、上移、下移、藏起来（或者放出来）；自己建的再加改名、删除。
 */
export function CategoryRow({
  item,
  index,
  categories,
  template,
  actions,
  onEditTemplate,
}: {
  item: CategoryInfo;
  index: number;
  // 整个清单：最下面那个没有“往下挪”
  categories: CategoryInfo[];
  // 这个类别用的模板。点“字段”改的就是它
  template: TemplateInfo | undefined;
  actions: CategoryActions;
  onEditTemplate: (template: TemplateInfo) => void;
}) {
  const { busy, renaming, setRenaming, confirming, setConfirming, run, replace, forget } = actions;
  const disabled = busy !== null;
  // 预制的类别（书籍、唱片、游戏、其他）不归任何人，不能改名、删除；只看归不归这个人（见 model.ts 的 CategoryInfo）
  const own = !item.preset;
  // 清单里有自建类别时，预制的几行右边补两颗等宽空位，让前面几颗按钮整列对齐
  const hasCustom = categories.some((entry) => !entry.preset);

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
                replace(result.category, result.template);
                setRenaming(null);
              }
              return result;
            });
          }}
        />
      ) : (
        <>
          {/* 名字留出一个最窄的宽度：窄屏上放不下时，右边那一组按钮整组换到下一行，名字不会被挤得只剩一个字 */}
          <span
            className={cn(
              "min-w-[7.5rem] flex-1 truncate text-sm",
              item.hidden && "text-muted-foreground",
            )}
          >
            {item.name}
            {item.hidden && <span className="ml-2 text-xs text-muted-foreground">已隐藏</span>}
          </span>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={disabled || !template}
              onClick={() => template && onEditTemplate(template)}
            >
              字段
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`往上挪“${item.name}”`}
              disabled={index === 0 || disabled}
              onClick={() => actions.move(item.id, -1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`往下挪“${item.name}”`}
              disabled={index === categories.length - 1 || disabled}
              onClick={() => actions.move(item.id, 1)}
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

            {own ? (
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
                        forget(result.category, result.template);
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
          </div>
        </>
      )}
    </li>
  );
}
