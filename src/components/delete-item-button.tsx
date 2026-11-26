"use client";

import { Trash2Icon } from "lucide-react";
import { deleteItemAction } from "@/app/items/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** 删除按钮。点了之后先弹窗确认，确认了才真的删除。 */
export function DeleteItemButton({ itemId, title }: { itemId: string; title: string }) {
  const formId = `delete-${itemId}`;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2Icon />
          删除
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{title}”？</AlertDialogTitle>
          <AlertDialogDescription>
            它的照片会一起删掉，删了就找不回来了。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* 按钮通过 form 属性关联到这个表单上，确认时提交 */}
        <form id={formId} action={deleteItemAction}>
          <input type="hidden" name="id" value={itemId} />
        </form>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction type="submit" form={formId} variant="destructive">
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
