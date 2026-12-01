"use client";

import { useState } from "react";
import { PlusIcon } from "lucide-react";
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
import { NativeSelect } from "@/components/item-form/fields";

interface AreaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type AreaOutcome = { ok: true } | { ok: false; error: string };

const NAME_MAX = 40;

/** 底下有确认和取消的弹窗，名字输入框按回车就能提交。 */
function NameForm({
  title,
  description,
  initialName,
  submitLabel,
  extra,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  initialName: string;
  submitLabel: string;
  // 名字下面可以多放一个选项
  extra?: React.ReactNode;
  onSubmit: (name: string) => Promise<AreaOutcome>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (value: string) => {
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(value);
      if (result.ok) onClose();
      else setError(result.error);
    } catch (error) {
      console.error("保存展示区没有成功", error);
      setError("没有保存成功，请稍后再试");
    } finally {
      setPending(false);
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
        <Label htmlFor="area-name">名字</Label>
        <Input
          id="area-name"
          value={name}
          maxLength={NAME_MAX}
          autoFocus
          required
          placeholder="比如 唱片区、游戏架、最爱的几件"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {extra}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={pending || name.trim() === ""}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** 新建展示区。可以顺便把未归类里某个类别的藏品放进去。 */
export function NewAreaDialog({
  open,
  onOpenChange,
  categories,
  onCreate,
}: AreaDialogProps & {
  categories: { id: string; label: string }[];
  onCreate: (name: string, categoryId?: string) => Promise<AreaOutcome>;
}) {
  const [categoryId, setCategoryId] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm
          title="新建展示区"
          description="首页会多出一个区，把藏品放进去之后按你定的顺序显示。"
          initialName=""
          submitLabel="新建"
          onClose={() => onOpenChange(false)}
          onSubmit={(name) => onCreate(name, categoryId || undefined)}
          extra={
            <div className="flex flex-col gap-2">
              <Label htmlFor="area-fill">顺便放进一些藏品</Label>
              <NativeSelect
                id="area-fill"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">先空着，之后自己整理</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    未归类里的“{category.label}”
                  </option>
                ))}
              </NativeSelect>
            </div>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/** 重命名展示区。 */
export function RenameAreaDialog({
  open,
  onOpenChange,
  currentName,
  onRename,
}: AreaDialogProps & {
  currentName: string;
  onRename: (name: string) => Promise<AreaOutcome>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* 只在打开时才渲染，所以每次打开都是一个新的表单，名字从当前的名字开始 */}
        {open && (
          <NameForm
            title="重命名展示区"
            description="改个名字，藏品和顺序都不变。"
            initialName={currentName}
            submitLabel="保存"
            onClose={() => onOpenChange(false)}
            onSubmit={onRename}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 删除展示区之前先确认。 */
export function DeleteAreaDialog({
  open,
  onOpenChange,
  name,
  itemCount,
  onDelete,
}: AreaDialogProps & {
  name: string;
  itemCount: number;
  onDelete: () => Promise<void>;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{name}”这个展示区？</AlertDialogTitle>
          <AlertDialogDescription>
            {itemCount > 0
              ? `里面的 ${itemCount} 件藏品不会被删，会回到“未归类”。`
              : "里面现在没有藏品。"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void onDelete()}>
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** 触发新建弹窗的按钮。 */
export function NewAreaButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <Button variant="ghost" className={className} onClick={onClick}>
      <PlusIcon />
      新建展示区
    </Button>
  );
}
