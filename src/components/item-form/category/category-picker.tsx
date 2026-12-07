"use client";

import { PlusIcon } from "lucide-react";
import { cn } from "cn";
import { isFreeCategory, type CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { ManageDialog, NewCategoryDialog } from "./category-dialogs";
import { TemplateDialog } from "@/components/item-form/template/template-dialog";
import { useCategoryDialogs } from "./use-category-dialogs";

interface CategoryPickerProps {
  // 这个空间能用的类别，藏起来的也在里面
  categories: CategoryInfo[];
  // 这个空间能用的模板，连同自己加的字段
  templates: TemplateInfo[];
  // 清单变了之后告诉外面，比如新建了一个、改了名
  onCategoriesChange: (next: CategoryInfo[]) => void;
  onTemplatesChange: (next: TemplateInfo[]) => void;
  // 选中的类别编号。null 表示自由添加
  value: string | null;
  // 选了哪个类别。刚新建的那个还没进清单，所以把类别本身交出去，外面就知道它用什么模板
  onChange: (category: CategoryInfo | null) => void;
  // 编辑时有的类别不能换：返回一句说明，能换时返回 null。不传表示都能换
  blocked?: (category: CategoryInfo) => string | null;
}

/**
 * 选类别。类别是录入时选的分类，每个类别用一个模板，模板决定要填哪些字段；都不选就是自由添加。
 * 新建类别、管理类别和模板也在这里：新建类别时挑一个模板，没有合适的就现建一个。
 */
export function CategoryPicker({
  categories,
  templates,
  onCategoriesChange,
  onTemplatesChange,
  value,
  onChange,
  blocked,
}: CategoryPickerProps) {
  const {
    dialog,
    setDialog,
    editing,
    freshTemplate,
    setFreshTemplate,
    editTemplate,
    closeTemplate,
    savedTemplate,
  } = useCategoryDialogs({ templates, onTemplatesChange });

  const selected = categories.find((item) => item.id === value);
  const template = templates.find((item) => item.id === selected?.templateId);
  // 藏起来的不显示，正在用的那个除外
  const visible = categories.filter(
    (item) => !isFreeCategory(item) && (!item.hidden || item.id === value),
  );

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="类别" className="flex flex-wrap gap-2">
        {visible.map((item) => {
          const reason = blocked?.(item);
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={item.id === value}
              disabled={Boolean(reason)}
              // 不能换时，鼠标停上去能看到原因
              title={reason ?? undefined}
              onClick={() => onChange(item)}
              className={cn(
                "h-9 rounded-full border px-4 text-sm transition-[background-color,border-color,color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10",
                item.id === value
                  ? "border-primary bg-primary text-primary-foreground disabled:opacity-100"
                  : "border-input text-muted-foreground hover:border-foreground/25 hover:text-foreground disabled:opacity-50 disabled:hover:border-input disabled:hover:text-muted-foreground",
              )}
            >
              {item.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDialog("new")}
          className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-border px-4 text-sm text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10"
        >
          <PlusIcon className="size-4" />
          新建类别
        </button>
      </div>

      {value === null ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          没有合适的类别也没关系，直接起个名字，其余随意。
        </p>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {template?.builtIn
            ? "目录里有的，打名字的时候就能选上，资料都是现成的；没有也没关系，写个名字就能存。"
            : "下面先填它是什么，录过的可以直接选。"}
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-1 rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            改为自由添加
          </button>
        </p>
      )}

      <div>
        <button
          type="button"
          onClick={() => setDialog("manage")}
          className="rounded text-xs text-muted-foreground underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          管理类别和模板
        </button>
      </div>

      {dialog === "new" && (
        <NewCategoryDialog
          templates={templates}
          preferred={freshTemplate}
          onClose={() => {
            setDialog(null);
            setFreshTemplate(null);
          }}
          onCreate={(category) => {
            setDialog(null);
            setFreshTemplate(null);
            onCategoriesChange([...categories, category]);
            onChange(category);
          }}
          onEditTemplate={(target) => editTemplate(target, "new")}
        />
      )}
      {dialog === "manage" && (
        <ManageDialog
          // 自由添加没有模板，也不归这里管
          categories={categories.filter((item) => !isFreeCategory(item))}
          templates={templates}
          onClose={() => setDialog(null)}
          onCategoriesChange={onCategoriesChange}
          onTemplatesChange={onTemplatesChange}
          onEditTemplate={(target) => editTemplate(target, "manage")}
        />
      )}
      {editing && (
        <TemplateDialog
          // 换一个模板就重新挂载，表单从头来
          key={editing === "new" ? "new" : editing.id}
          template={editing === "new" ? undefined : editing}
          onClose={closeTemplate}
          onSaved={savedTemplate}
        />
      )}
    </div>
  );
}
