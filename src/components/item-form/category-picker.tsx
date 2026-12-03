"use client";

import { useState } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { cn } from "cn";
import {
  createCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
  renameCategoryAction,
  setCategoryHiddenAction,
} from "@/app/categories/actions";
import { deleteTemplateAction } from "@/app/templates/actions";
import {
  isBuiltInCategory,
  isFreeCategory,
  type CategoryInfo,
} from "@/lib/categories/model";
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
import { TemplateDialog } from "./template-dialog";
import { NativeSelect } from "./fields";

const NAME_MAX = 40;

type Outcome = { ok: true } | { ok: false; error: string };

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
  // 打开的是哪个弹窗：新建类别，或者管理
  const [dialog, setDialog] = useState<"new" | "manage" | null>(null);
  // 正在新建（"new"）或者修改的模板。没有时是 null
  const [editing, setEditing] = useState<TemplateInfo | "new" | null>(null);
  // 模板的弹窗关掉之后，回到原来那个弹窗
  const [backTo, setBackTo] = useState<"new" | "manage" | null>(null);
  // 刚建好的模板：回到新建类别时替人选上
  const [freshTemplate, setFreshTemplate] = useState<string | null>(null);

  const selected = categories.find((item) => item.id === value);
  const template = templates.find((item) => item.id === selected?.templateId);
  // 藏起来的不显示，正在用的那个除外
  const visible = categories.filter(
    (item) => !isFreeCategory(item) && (!item.hidden || item.id === value),
  );

  const editTemplate = (target: TemplateInfo | "new", from: "new" | "manage") => {
    setDialog(null);
    setBackTo(from);
    setEditing(target);
  };
  const closeTemplate = () => {
    setEditing(null);
    if (backTo) setDialog(backTo);
  };
  const savedTemplate = (saved: TemplateInfo) => {
    onTemplatesChange(
      templates.some((item) => item.id === saved.id)
        ? templates.map((item) => (item.id === saved.id ? saved : item))
        : [...templates, saved],
    );
    setEditing(null);
    if (backTo === "new") setFreshTemplate(saved.id);
    if (backTo) setDialog(backTo);
  };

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
            : "下面先填它是什么，录过的作品可以直接选。"}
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

/** 新建一个类别：起个名字，挑一个模板。 */
function NewCategoryDialog({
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
              maxLength={NAME_MAX}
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
function ManageDialog({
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
  const [error, setError] = useState<string | null>(null);
  // 正在改名的那个类别
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // 点过一次删除的，要再确认一次：类别的编号，或者模板的编号
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, action: () => Promise<Outcome | void>) => {
    setBusy(id);
    setError(null);
    try {
      const result = await action();
      if (result && !result.ok) setError(result.error);
    } catch (error) {
      console.error("没有改成功", error);
      setError("没有改成功，请稍后再试");
    } finally {
      setBusy(null);
    }
  };

  const replace = (category: CategoryInfo) =>
    onCategoriesChange(categories.map((item) => (item.id === category.id ? category : item)));

  // 和服务器上的挪法一样：只在选了模板的类别之间换位置
  const move = (id: string, direction: -1 | 1) => {
    const from = categories.findIndex((item) => item.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= categories.length) return;
    const next = [...categories];
    [next[from], next[to]] = [next[to], next[from]];
    onCategoriesChange(next);
    void run(id, () => moveCategoryAction(id, direction));
  };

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
                <li
                  key={item.id}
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
                        maxLength={NAME_MAX}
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
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium tracking-[0.2em]">模板</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              模板决定要填哪些字段。几个类别可以共用一个，改了模板，用它的类别都跟着变。
            </p>
            <ul className="flex flex-col gap-1">
              {templates.map((template) => {
                const using = categories.filter((item) => item.templateId === template.id).length;
                return (
                  <li
                    key={template.id}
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
              })}
            </ul>
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => onEditTemplate("new")}>
                <PlusIcon /> 新建模板
              </Button>
            </div>
          </section>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
