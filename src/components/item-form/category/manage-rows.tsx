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
  return (
    <li
      className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 transition-colors hover:bg-muted/60"
    >
      {renaming?.id === item.id ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = renaming.name;
            void run(item.id, async () => {
              const result = await renameCategoryAction(item.id, name);
              if (result.ok) {
                replace(result.category);
                setRenaming(null);
              }
              return result;
            });
          }}
        >
          <Input
            aria-label="新的名字"
            value={renaming.name}
            maxLength={CATEGORY_NAME_MAX}
            autoFocus
            className="min-w-0 flex-1"
            onChange={(event) => setRenaming({ id: item.id, name: event.target.value })}
          />
          <Button type="submit" size="sm" disabled={renaming.name.trim() === ""}>
            保存
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>
            取消
          </Button>
        </form>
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
            disabled={index === 0 || busy !== null}
            onClick={() => move(item.id, -1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`往下挪“${item.name}”`}
            disabled={index === categories.length - 1 || busy !== null}
            onClick={() => move(item.id, 1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={item.hidden ? `把“${item.name}”放出来` : `把“${item.name}”藏起来`}
            disabled={busy !== null}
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

          {!isBuiltInCategory(item.id) && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`给“${item.name}”改名`}
                disabled={busy !== null}
                onClick={() => setRenaming({ id: item.id, name: item.name })}
              >
                <PencilIcon />
              </Button>
              {confirming === item.id ? (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={busy !== null}
                    onClick={() =>
                      run(item.id, async () => {
                        const result = await deleteCategoryAction(item.id);
                        if (result.ok) {
                          onCategoriesChange(categories.filter((other) => other.id !== item.id));
                          setConfirming(null);
                        }
                        return result;
                      })
                    }
                  >
                    确认删除
                  </Button>
                  <Button type="button" size="xs" variant="ghost" onClick={() => setConfirming(null)}>
                    取消
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`删除“${item.name}”`}
                  disabled={busy !== null}
                  onClick={() => setConfirming(item.id)}
                >
                  <Trash2Icon />
                </Button>
              )}
            </>
          )}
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

  // 删掉一个模板。删不掉的原因由服务器给出，显示在弹窗底下
  const removeTemplate = (template: TemplateInfo) =>
    run(template.id, async (): Promise<Outcome> => {
      const result = await deleteTemplateAction(template.id);
      if (result.ok) {
        onTemplatesChange(templates.filter((item) => item.id !== template.id));
        setConfirming(null);
        return { ok: true };
      }
      return { ok: false, error: result.error ?? "没有删掉，请稍后再试" };
    });
  return (
    <li
      className="flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 transition-colors hover:bg-muted/60"
    >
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
      {!template.builtIn &&
        (confirming === template.id ? (
          <>
            <Button
              type="button"
              size="xs"
              variant="destructive"
              disabled={busy !== null}
              onClick={() => void removeTemplate(template)}
            >
              确认删除
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={() => setConfirming(null)}>
              取消
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`删除模板“${template.name}”`}
            disabled={busy !== null}
            onClick={() => setConfirming(template.id)}
          >
            <Trash2Icon />
          </Button>
        ))}
    </li>
  );
}
