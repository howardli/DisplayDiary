"use client";

// 选类别时点出来的“管理类别”弹窗（见 category-picker.tsx）。
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CategoryInfo } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { CategoryRow } from "./manage-rows";
import { useManageCategories } from "./use-manage-categories";

/**
 * 管理类别：一个类别一行，点“字段”改它录的时候要填什么，其余是藏起来、挪位置，自己建的还能改名、删除。
 * 一个类别一个模板，所以不再有单独的模板清单：模板的事都在它那一行上。
 */
export function ManageDialog({
  categories,
  templates,
  onClose,
  onCategoriesChange,
  onTemplatesChange,
  onEditTemplate,
}: {
  // 选了模板的类别，藏起来的也在里面
  categories: CategoryInfo[];
  templates: TemplateInfo[];
  onClose: () => void;
  onCategoriesChange: (next: CategoryInfo[]) => void;
  onTemplatesChange: (next: TemplateInfo[]) => void;
  // 点了某一行的“字段”：改那个类别的模板
  onEditTemplate: (template: TemplateInfo) => void;
}) {
  const actions = useManageCategories({
    categories,
    onCategoriesChange,
    templates,
    onTemplatesChange,
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>管理类别</DialogTitle>
          <DialogDescription>
            点“字段”改一个类别录的时候要填什么。用不上的类别可以藏起来，里面的藏品不受影响；
            内置的类别只能藏起来或者挪位置。
          </DialogDescription>
        </DialogHeader>

        {/* 清单可能比屏幕高，所以让它自己滚，别把“完成”挤出屏幕 */}
        <div className="flex max-h-[60vh] flex-col overflow-y-auto overscroll-contain pr-1">
          <ul className="flex flex-col gap-1">
            {categories.map((item, index) => (
              <CategoryRow
                key={item.id}
                item={item}
                index={index}
                categories={categories}
                template={templates.find((template) => template.id === item.templateId)}
                actions={actions}
                onEditTemplate={onEditTemplate}
              />
            ))}
          </ul>
        </div>

        {actions.error && <p className="text-sm text-destructive">{actions.error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
