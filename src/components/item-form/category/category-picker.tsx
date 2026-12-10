"use client";

import { PlusIcon } from "lucide-react";
import { cn } from "cn";
import { isFreeCategory, type CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { chipClass, chipOffClass, chipOnClass, chipTrackClass } from "@/components/item-form/form-bits";
import { mutedLinkClass } from "@/components/shared/link-classes";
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
  // 类别下面一行小字，说清现在这条路怎么走。不给就不出：编辑一件挂着作品和版本的，类别那几格是灰的，没什么好交代的
  hint?: string;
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
  hint,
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

  // 藏起来的不显示，正在用的那个除外。自由添加排在最后，也是一格：点它就是“不为难，起个名字就行”
  const visible = categories.filter(
    (item) => !isFreeCategory(item) && (!item.hidden || item.id === value),
  );
  // 自由添加那一格。编辑一件记着作品和版本的时也不能换到它（见 blocked），和别的格一样灰着
  const free = categories.find(isFreeCategory);
  const freeReason = value !== null && free ? (blocked?.(free) ?? null) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="类别" className={chipTrackClass}>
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
                className={cn(chipClass, item.id === value ? chipOnClass : chipOffClass)}
              >
                {item.name}
              </button>
            );
          })}
          {free && (
            <button
              type="button"
              role="radio"
              aria-checked={value === null}
              disabled={Boolean(freeReason)}
              title={freeReason ?? undefined}
              onClick={() => onChange(null)}
              className={cn(chipClass, value === null ? chipOnClass : chipOffClass)}
            >
              {free.name}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setDialog("new")}
          className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-border px-3.5 text-[13px] text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-10"
        >
          <PlusIcon className="size-4" />
          新建类别
        </button>
      </div>

      {/* 不常点的入口。新建时前面带一句小字，说清现在这条路怎么走；窄屏上放不下时它自己换到下一行，不把那句话拆断 */}
      <p className="flex flex-wrap items-center gap-x-2 text-[13px] leading-relaxed text-muted-foreground">
        {hint}
        <button
          type="button"
          onClick={() => setDialog("manage")}
          className={cn(mutedLinkClass, "whitespace-nowrap")}
        >
          管理类别和模板
        </button>
      </p>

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
