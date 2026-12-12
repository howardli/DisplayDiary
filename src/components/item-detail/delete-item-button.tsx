"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Trash2Icon } from "lucide-react";
import { deleteItemAction, type DeleteState } from "@/lib/items/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/**
 * 删除按钮。点了之后先弹窗确认，确认了才真的删除。
 * 提交期间拦住关闭，登录过期或出错时把错误留在弹窗里，不再静默关窗。
 * backHref 是删完以后回到哪儿，比如这件藏品所在的盒子；不给就回首页。
 */
export function DeleteItemButton({
  itemId,
  title,
  backHref,
}: {
  itemId: string;
  title: string;
  backHref?: string;
}) {
  const formId = `delete-${itemId}`;
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteItemAction, {});

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      {/* 平时是安静的文字，只有确认弹窗里的那个按钮才是红的 */}
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
        >
          <Trash2Icon />
          删除
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>删除“{title}”？</AlertDialogTitle>
          <AlertDialogDescription>
            它的照片会一起删掉，删了就找不回来了。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* 按钮通过 form 属性关联到这个表单上，确认时提交；成功后服务器跳转，失败时留在弹窗里报错 */}
        <form id={formId} action={action}>
          <input type="hidden" name="id" value={itemId} />
          {backHref && <input type="hidden" name="back" value={backHref} />}
        </form>
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
            {state.expired && (
              <>
                {" "}
                <Link href="/login" className="underline underline-offset-3">
                  去重新登录
                </Link>
              </>
            )}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
          <Button type="submit" form={formId} variant="destructive" disabled={pending}>
            删除
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
