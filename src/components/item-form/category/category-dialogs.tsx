"use client";

// 选类别时点出来的两个弹窗（见 category-picker.tsx）：新建一个类别，管理类别和模板。
import { useState } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { createCategoryAction } from "@/lib/categories/actions";
import { CATEGORY_NAME_MAX, type CategoryInfo } from "@/lib/categories/model";
import { templateOf, type TemplateInfo } from "@/lib/templates/model";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CategoryRow, TemplateRow } from "./manage-rows";
import { useManageCategories } from "./use-manage-categories";

/** 新建一个类别：起个名字，挑一个模板。 */
export function NewCategoryDialog({
  templates,
  preferred,
  onClose,
  onCreate,
  onEditTemplate,
}: {
  templates: TemplateInfo[];
  // 刚建好的模板，一打开就替人选上
  preferred: string | null;
  onClose: () => void;
  onCreate: (category: CategoryInfo) => void;
  onEditTemplate: (target: TemplateInfo | "new") => void;
}) {
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(
    templates.some((item) => item.id === preferred) ? preferred! : (templates[0]?.id ?? ""),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const template = templates.find((item) => item.id === templateId);
  const def = template ? templateOf(template) : undefined;
  // 自建的模板还没有字段时，提醒一下：不加点字段，录的时候只有名字
  const empty = template && !template.builtIn && template.fields.length === 0;

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await createCategoryAction(name, templateId);
      if (result.ok) {
        onCreate(result.category);
        onClose();
      } else setError(result.error);
    } catch (error) {
      console.error("新建类别没有成功", error);
      setError("没有保存成功，请稍后再试");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新建类别</DialogTitle>
          <DialogDescription>
            类别是录入时选的分类。它用一个模板，模板决定要填哪些字段。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="category-name">名字</Label>
            <Input
              id="category-name"
              value={name}
              maxLength={CATEGORY_NAME_MAX}
              autoFocus
              required
              placeholder="比如 画册、黑胶"
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="category-template">模板</Label>
            <NativeSelect
              id="category-template"
              value={templateId}
              onChange={(event) => setTemplateId(event.target.value)}
            >
              {templates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.builtIn ? "" : "（自建）"}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {empty
                ? "这个模板还没有字段，录的时候只有名字、两个日期和照片。"
                : def?.hint || "自己建的模板，三层都能加字段。"}
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              <button
                type="button"
                onClick={() => onEditTemplate("new")}
                className="rounded text-muted-foreground underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                新建一个模板
              </button>
              {template && !template.builtIn && (
                <button
                  type="button"
                  onClick={() => onEditTemplate(template)}
                  className="rounded text-muted-foreground underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {empty ? "先给它加几个字段" : "改它的字段"}
                </button>
              )}
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={pending || name.trim() === "" || templateId === ""}>
              {pending && <Loader2Icon className="animate-spin" />}
              新建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 管理类别和模板：类别能藏起来、挪位置，自己建的还能改名、删除；模板能改自己加的字段。 */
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
  onEditTemplate: (target: TemplateInfo | "new") => void;
}) {
  const actions = useManageCategories(categories, onCategoriesChange);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>管理类别和模板</DialogTitle>
          <DialogDescription>
            用不上的类别可以藏起来，里面的藏品不受影响。内置的类别只能藏起来或者挪位置；
            自带的模板只能往上加字段。
          </DialogDescription>
        </DialogHeader>

        {/* 两个清单可能比屏幕高，所以让它们自己滚，别把“完成”挤出屏幕 */}
        <div className="flex max-h-[60vh] flex-col gap-6 overflow-y-auto overscroll-contain pr-1">
          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium tracking-[0.2em]">类别</h3>
            <ul className="flex flex-col gap-1">
              {categories.map((item, index) => (
                <CategoryRow
                  key={item.id}
                  item={item}
                  index={index}
                  categories={categories}
                  actions={actions}
                  onCategoriesChange={onCategoriesChange}
                />
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium tracking-[0.2em]">模板</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              模板决定要填哪些字段。几个类别可以共用一个，改了模板，用它的类别都跟着变。
            </p>
            <ul className="flex flex-col gap-1">
              {templates.map((template) => (
                <TemplateRow
                  key={template.id}
                  template={template}
                  using={categories.filter((item) => item.templateId === template.id).length}
                  templates={templates}
                  onTemplatesChange={onTemplatesChange}
                  onEditTemplate={onEditTemplate}
                  actions={actions}
                />
              ))}
            </ul>
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => onEditTemplate("new")}>
                <PlusIcon /> 新建模板
              </Button>
            </div>
          </section>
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
