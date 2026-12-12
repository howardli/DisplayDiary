"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { useAsyncAction } from "@/components/shared/use-async-action";
import { AREA_NAME_MAX, type AreaResult } from "@/lib/areas/model";

/** 弹窗关掉时告诉外面。 */
type OnOpenChange = (open: boolean) => void;

// 删只含子盒子的盒子时，下拉框里代表“首页顶层”的固定值
const MOVE_TO_ROOT = "__root__";

/** 底下有确认和取消的弹窗，名字输入框按回车就能提交。 */
function NameForm({
  title,
  description,
  initialName,
  submitLabel,
  placeholder,
  extra,
  onSubmit,
  onClose,
  onPendingChange,
}: {
  title: string;
  description: string;
  initialName: string;
  submitLabel: string;
  placeholder: string;
  // 名字下面可以多放一个选项
  extra?: React.ReactNode;
  onSubmit: (name: string) => Promise<AreaResult>;
  onClose: () => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [name, setName] = useState(initialName);
  const { pending, error, setError, run } = useAsyncAction();

  const submit = async (value: string) => {
    onPendingChange?.(true);
    try {
      const result = await run(() => onSubmit(value), { log: "保存盒子没有成功" });
      if (!result) return;
      if (result.ok) onClose();
      else setError(result.error);
    } finally {
      onPendingChange?.(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(name);
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-2">
        <Label htmlFor="box-name">名字</Label>
        <Input
          id="box-name"
          value={name}
          maxLength={AREA_NAME_MAX}
          autoFocus
          required
          placeholder={placeholder}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {extra}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={pending || name.trim() === ""}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * 新建盒子。parentName 留空是在首页建顶层盒子（“未装盒”有旧藏品时可顺便放进某类别）；
 * 传入 parentName 是在那个盒子里建子盒子。打开时才挂载表单，关窗自动清掉上次选中的类别与输入。
 */
export function NewBoxDialog({
  open,
  onOpenChange,
  parentName,
  categories = [],
  unassignedCount = 0,
  onCreate,
}: {
  open: boolean;
  onOpenChange: OnOpenChange;
  // 在哪个盒子里建子盒子；留空是在首页建顶层盒子
  parentName?: string;
  categories?: { id: string; label: string }[];
  // “未装盒”里还有几件旧藏品。一件都没有就不问“顺便放进一些藏品”
  unassignedCount?: number;
  onCreate: (name: string, categoryId?: string) => Promise<AreaResult>;
}) {
  const [pending, setPending] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        {open && (
          <NewBoxForm
            parentName={parentName}
            categories={categories}
            unassignedCount={unassignedCount}
            onCreate={onCreate}
            onClose={() => onOpenChange(false)}
            onPendingChange={setPending}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewBoxForm({
  parentName,
  categories,
  unassignedCount,
  onCreate,
  onClose,
  onPendingChange,
}: {
  parentName?: string;
  categories: { id: string; label: string }[];
  unassignedCount: number;
  onCreate: (name: string, categoryId?: string) => Promise<AreaResult>;
  onClose: () => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const isChild = Boolean(parentName);
  return (
    <NameForm
      title={isChild ? "新建子盒" : "新建盒子"}
      description={
        isChild
          ? `会在「${parentName}」里多出一个子盒子。点开它，里面可以继续放藏品或子盒子。`
          : "首页会多出一个盒子。点开盒子，用“录入”把东西放进去。"
      }
      initialName=""
      submitLabel="新建"
      placeholder={isChild ? "比如 Switch、上层、限定版" : "比如 书、游戏、常听的唱片"}
      onClose={onClose}
      onPendingChange={onPendingChange}
      onSubmit={(name) => onCreate(name, !isChild && categoryId ? categoryId : undefined)}
      extra={
        !isChild && unassignedCount > 0 ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="box-fill">顺便放进一些藏品</Label>
            <NativeSelect
              id="box-fill"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">先空着，之后自己整理</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  未装盒里的“{category.label}”
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : undefined
      }
    />
  );
}

/**
 * 重命名盒子。只在打开时才挂上（见 boxes-home.tsx、child-boxes-section.tsx），所以每次打开都是一个新表单。
 */
export function RenameBoxDialog({
  onOpenChange,
  currentName,
  onRename,
}: {
  onOpenChange: OnOpenChange;
  currentName: string;
  onRename: (name: string) => Promise<AreaResult>;
}) {
  const [pending, setPending] = useState(false);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <NameForm
          title="重命名盒子"
          description="改个名字，里面的东西和顺序都不变。"
          initialName={currentName}
          submitLabel="保存"
          placeholder="比如 书、游戏、常听的唱片"
          onClose={() => onOpenChange(false)}
          onPendingChange={setPending}
          onSubmit={onRename}
        />
      </DialogContent>
    </Dialog>
  );
}

/** 根据直接藏品和子盒数量生成删除弹窗的说明文字。 */
function deleteDescription(
  directItemCount: number,
  childBoxCount: number,
  hasOtherBoxes: boolean,
): string {
  if (directItemCount === 0 && childBoxCount === 0) return "里面现在没有藏品。";
  if (directItemCount > 0 && childBoxCount === 0) {
    return hasOtherBoxes
      ? `里面的 ${directItemCount} 件藏品不会被删，会一起挪到你选的那个盒子的最后。`
      : `里面的 ${directItemCount} 件藏品不会被删，可是没有别的盒子能放它们。先新建一个盒子，再来删这个。`;
  }
  if (directItemCount > 0 && childBoxCount > 0) {
    return hasOtherBoxes
      ? `里面的 ${directItemCount} 件藏品和 ${childBoxCount} 个子盒子不会被删，会一起挪到你选的那个盒子。`
      : `里面的 ${directItemCount} 件藏品和 ${childBoxCount} 个子盒子不会被删，可是没有别的盒子能放它们。先新建一个盒子，或者先把子盒子移出来，再来删这个。`;
  }
  return `里面的 ${childBoxCount} 个子盒子不会被删，会一起挪到你选的位置。`;
}

/**
 * 删除盒子之前先确认。里面的藏品和子盒子都不会被删：
 * - 有直接藏品时必须选一个非后代盒子；
 * - 没有直接藏品、只有子盒子时可以选别的盒子或“首页（变成顶层盒子）”；
 * - 空盒子直接删。目标位置重名时会留在弹窗内提示错误。
 */
export function DeleteBoxDialog({
  onOpenChange,
  name,
  directItemCount,
  childBoxCount,
  others,
  onDelete,
}: {
  onOpenChange: OnOpenChange;
  name: string;
  directItemCount: number;
  childBoxCount: number;
  // 合法的目标盒子（已排除自己和所有后代）
  others: { id: string; label: string }[];
  // moveTo：盒子编号；null 表示挪回首页顶层；undefined 表示空盒无需目标
  onDelete: (moveTo?: string | null) => Promise<AreaResult>;
}) {
  const [choice, setChoice] = useState("");
  const { pending, error, setError, run } = useAsyncAction();

  const needsTarget = directItemCount > 0 || childBoxCount > 0;
  // 只有子盒子、没有直接藏品时，允许把子盒子挪到首页顶层
  const canMoveToRoot = directItemCount === 0 && childBoxCount > 0;
  const hasChoices = others.length > 0 || canMoveToRoot;
  const ready = !needsTarget || choice !== "";

  const handleConfirm = async () => {
    const moveTo = !needsTarget ? undefined : choice === MOVE_TO_ROOT ? null : choice;
    const result = await run(() => onDelete(moveTo), { log: "删除盒子没有成功" });
    if (!result) return;
    if (result.ok) onOpenChange(false);
    else setError(result.error);
  };

  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <AlertDialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{name}”这个盒子？</AlertDialogTitle>
          <AlertDialogDescription>
            {deleteDescription(directItemCount, childBoxCount, others.length > 0)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsTarget && hasChoices && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="box-move-to">
              {canMoveToRoot ? "子盒子挪到哪里" : "挪到哪个盒子"}
            </Label>
            <NativeSelect
              id="box-move-to"
              value={choice}
              autoFocus
              onChange={(event) => {
                setChoice(event.target.value);
                setError(null);
              }}
            >
              <option value="" disabled>
                {canMoveToRoot ? "选一个位置" : "选一个盒子"}
              </option>
              {canMoveToRoot && <option value={MOVE_TO_ROOT}>首页（变成顶层盒子）</option>}
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!ready || pending}
            onClick={(event) => {
              // 阻止默认立即关闭，等服务器确认删除成功再关，出错时把错留在弹窗里
              event.preventDefault();
              void handleConfirm();
            }}
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
