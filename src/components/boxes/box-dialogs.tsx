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
import { NativeSelect } from "@/components/item-form/fields";

interface BoxDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type BoxOutcome = { ok: true } | { ok: false; error: string };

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
  onSubmit: (name: string) => Promise<BoxOutcome>;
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
      console.error("保存盒子没有成功", error);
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
        <Label htmlFor="box-name">名字</Label>
        <Input
          id="box-name"
          value={name}
          maxLength={NAME_MAX}
          autoFocus
          required
          placeholder="比如 书、游戏、常听的唱片"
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

/** 新建盒子。可以顺便把未装盒里某个类别的藏品放进去。 */
export function NewBoxDialog({
  open,
  onOpenChange,
  categories,
  onCreate,
}: BoxDialogProps & {
  categories: { id: string; label: string }[];
  onCreate: (name: string, categoryId?: string) => Promise<BoxOutcome>;
}) {
  const [categoryId, setCategoryId] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm
          title="新建盒子"
          description="首页会多出一个盒子。把藏品放进去，点开盒子就能看到它们。"
          initialName=""
          submitLabel="新建"
          onClose={() => onOpenChange(false)}
          onSubmit={(name) => onCreate(name, categoryId || undefined)}
          extra={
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
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/** 重命名盒子。 */
export function RenameBoxDialog({
  open,
  onOpenChange,
  currentName,
  onRename,
}: BoxDialogProps & {
  currentName: string;
  onRename: (name: string) => Promise<BoxOutcome>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* 只在打开时才渲染，所以每次打开都是一个新的表单，名字从当前的名字开始 */}
        {open && (
          <NameForm
            title="重命名盒子"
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

/** 删除盒子之前先确认。 */
export function DeleteBoxDialog({
  open,
  onOpenChange,
  name,
  itemCount,
  onDelete,
}: BoxDialogProps & {
  name: string;
  itemCount: number;
  onDelete: () => Promise<void>;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{name}”这个盒子？</AlertDialogTitle>
          <AlertDialogDescription>
            {itemCount > 0
              ? `里面的 ${itemCount} 件藏品不会被删，会回到“未装盒”。`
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
