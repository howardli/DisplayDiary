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
import {
  isBuiltInCategory,
  isStandardCategory,
  type CategoryInfo,
} from "@/lib/categories/model";
import { CATEGORIES, STANDARD_TEMPLATE_IDS } from "@/lib/categories/registry";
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

// 新建类别时，每个字段模板后面的一句说明
const TEMPLATE_HINTS: Record<(typeof STANDARD_TEMPLATE_IDS)[number], string> = {
  book: "作者、出版社、出版年、ISBN。能搜到目录里的书，也能扫 ISBN",
  music: "艺术家、媒体格式、厂牌、目录编号。能搜到目录里的唱片",
  game: "平台、版本名、地区。能搜到目录里的游戏",
};

const NAME_MAX = 40;

type Outcome = { ok: true } | { ok: false; error: string };

interface CategoryPickerProps {
  // 这个空间能用的标品类别，藏起来的也在里面
  categories: CategoryInfo[];
  // 清单变了之后告诉外面，比如新建了一个、改了名
  onCategoriesChange: (next: CategoryInfo[]) => void;
  // 选中的类别编号。null 表示自由添加
  value: string | null;
  // 选了哪个类别。刚新建的那个还没进清单，所以把类别本身交出去，外面就知道它用什么字段
  onChange: (category: CategoryInfo | null) => void;
  // 编辑时有的类别不能换：返回一句说明，能换时返回 null。不传表示都能换
  blocked?: (category: CategoryInfo) => string | null;
}

/**
 * 选类别。只有标品才有类别；都不选就是自由添加。
 * 新建和管理类别也在这里，新建时挑一个标品的字段。
 */
export function CategoryPicker({
  categories,
  onCategoriesChange,
  value,
  onChange,
  blocked,
}: CategoryPickerProps) {
  const [dialog, setDialog] = useState<"new" | "manage" | null>(null);

  // 藏起来的不显示，正在用的那个除外
  const standard = categories.filter(isStandardCategory);
  const visible = standard.filter((item) => !item.hidden || item.id === value);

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
                "h-9 rounded-full border px-4 text-sm transition-[background-color,border-color,color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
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
          className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-border px-4 text-sm text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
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
          这是一件标品，下面要填它在目录里是哪一个。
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
          管理类别
        </button>
      </div>

        <NewCategoryDialog
          open={dialog === "new"}
          onOpenChange={(open) => setDialog(open ? "new" : null)}
          onCreate={(category) => {
            onCategoriesChange([...categories, category]);
            onChange(category);
          }}
        />
      {dialog === "manage" && (
        <ManageCategoriesDialog
          categories={standard}
          onClose={() => setDialog(null)}
          onChange={onCategoriesChange}
        />
      )}
    </div>
  );
}

/** 新建一个类别：起个名字，挑一个标品的字段。 */
function NewCategoryDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (category: CategoryInfo) => void;
}) {
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<(typeof STANDARD_TEMPLATE_IDS)[number]>("book");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await createCategoryAction(name, template);
      if (result.ok) {
        onCreate(result.category);
        onOpenChange(false);
      } else setError(result.error);
    } catch (error) {
      console.error("新建类别没有成功", error);
      setError("没有保存成功，请稍后再试");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* 只在打开时才渲染，所以每次打开都是一个新的表单 */}
        {open && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>新建类别</DialogTitle>
              <DialogDescription>
                只有标品才有类别。新建的类别借一个标品的字段，也能搜到目录里的东西。
              </DialogDescription>
            </DialogHeader>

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
              <p className="text-[13px] font-medium">字段像</p>
              <div role="radiogroup" aria-label="字段" className="flex flex-col gap-2">
                {STANDARD_TEMPLATE_IDS.map((id) => (
                  <label
                    key={id}
                    className={cn(
                      "flex cursor-pointer flex-col gap-0.5 rounded-2xl border px-4 py-3 transition-[border-color,background-color]",
                      template === id ? "border-ring bg-gold/10" : "border-border",
                    )}
                  >
                    <span className="text-sm font-medium">像{CATEGORIES[id].label}</span>
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      {TEMPLATE_HINTS[id]}
                    </span>
                    <input
                      type="radio"
                      name="category-template"
                      value={id}
                      className="sr-only"
                      checked={template === id}
                      onChange={() => setTemplate(id)}
                    />
                  </label>
                ))}
              </div>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="submit" disabled={pending || name.trim() === ""}>
                {pending && <Loader2Icon className="animate-spin" />}
                新建
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 管理类别：藏起来或者放出来、挪位置；自己建的还能改名、删除。 */
function ManageCategoriesDialog({
  categories,
  onClose,
  onChange,
}: {
  categories: CategoryInfo[];
  onClose: () => void;
  onChange: (next: CategoryInfo[]) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  // 正在改名的那个
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // 点过一次删除的，要再确认一次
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
    onChange(categories.map((item) => (item.id === category.id ? category : item)));

  // 和服务器上的挪法一样：只在标品之间换位置
  const move = (id: string, direction: -1 | 1) => {
    const from = categories.findIndex((item) => item.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= categories.length) return;
    const next = [...categories];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
    void run(id, () => moveCategoryAction(id, direction));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>管理类别</DialogTitle>
          <DialogDescription>
            用不上的可以藏起来，里面的藏品不受影响。内置的只能藏起来或者挪位置。
          </DialogDescription>
        </DialogHeader>

        {/* 类别多了列表会比屏幕高，所以让它自己滚，别把“完成”挤出屏幕 */}
        <ul className="flex max-h-[55vh] flex-col gap-1 overflow-y-auto overscroll-contain">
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
                                  onChange(categories.filter((other) => other.id !== item.id));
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
