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
import { AREA_NAME_MAX } from "@/lib/areas/model";

type BoxOutcome = { ok: true } | { ok: false; error: string };

/** 弹窗关掉时告诉外面。 */
type OnOpenChange = (open: boolean) => void;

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
          maxLength={AREA_NAME_MAX}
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

/**
 * 新建盒子。录进来的藏品都在盒子里，只有以前没装盒的旧藏品才留在“未装盒”；
 * 那儿还有东西时，可以顺便把其中某个类别的放进新盒子。
 * 首页上一直挂着它，开和关由外面管（open）。
 */
export function NewBoxDialog({
  open,
  onOpenChange,
  categories,
  unassignedCount,
  onCreate,
}: {
  open: boolean;
  onOpenChange: OnOpenChange;
  categories: { id: string; label: string }[];
  // “未装盒”里还有几件旧藏品。一件都没有就不问“顺便放进一些藏品”
  unassignedCount: number;
  onCreate: (name: string, categoryId?: string) => Promise<BoxOutcome>;
}) {
  const [categoryId, setCategoryId] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm
          title="新建盒子"
          description="首页会多出一个盒子。点开盒子，用“录入”把东西放进去。"
          initialName=""
          submitLabel="新建"
          onClose={() => onOpenChange(false)}
          onSubmit={(name) => onCreate(name, categoryId || undefined)}
          extra={
            unassignedCount > 0 ? (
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
      </DialogContent>
    </Dialog>
  );
}

/**
 * 重命名盒子。只在打开时才挂上（见 boxes-home.tsx），所以每次打开都是一个新表单，名字从当前的名字开始。
 */
export function RenameBoxDialog({
  onOpenChange,
  currentName,
  onRename,
}: {
  onOpenChange: OnOpenChange;
  currentName: string;
  onRename: (name: string) => Promise<BoxOutcome>;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm
          title="重命名盒子"
          description="改个名字，藏品和顺序都不变。"
          initialName={currentName}
          submitLabel="保存"
          onClose={() => onOpenChange(false)}
          onSubmit={onRename}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * 删除盒子之前先确认。里面还有藏品时要先选一个别的盒子：每件藏品都要在一个盒子里，
 * 它们会整体挪到那个盒子的最后，然后才删。没有别的盒子可放时不让删。
 * 和重命名一样只在打开时才挂上。
 */
export function DeleteBoxDialog({
  onOpenChange,
  name,
  itemCount,
  others,
  onDelete,
}: {
  onOpenChange: OnOpenChange;
  name: string;
  itemCount: number;
  // 别的盒子，里面的藏品可以挪过去
  others: { id: string; name: string }[];
  // moveTo 是藏品要挪去的盒子；盒子是空的时不用带
  onDelete: (moveTo?: string) => Promise<void>;
}) {
  const [moveTo, setMoveTo] = useState("");
  // 里面有东西时，要先选好挪到哪儿才能删
  const needsTarget = itemCount > 0;
  const ready = !needsTarget || moveTo !== "";

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{name}”这个盒子？</AlertDialogTitle>
          <AlertDialogDescription>
            {!needsTarget
              ? "里面现在没有藏品。"
              : others.length > 0
                ? `里面的 ${itemCount} 件藏品不会被删，会一起挪到你选的那个盒子的最后。`
                : `里面的 ${itemCount} 件藏品不会被删，可是没有别的盒子能放它们。先新建一个盒子，再来删这个。`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsTarget && others.length > 0 && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="box-move-to">挪到哪个盒子</Label>
            <NativeSelect
              id="box-move-to"
              value={moveTo}
              autoFocus
              onChange={(event) => setMoveTo(event.target.value)}
            >
              <option value="" disabled>
                选一个盒子
              </option>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!ready}
            onClick={() => void onDelete(needsTarget ? moveTo : undefined)}
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
