"use client";

// 账号页上的两块：改密码（要填对当前密码），退出所有设备。账号页（src/app/(app)/account/page.tsx）用。
import { useEffect, useActionState } from "react";
import { toast } from "sonner";
import { changePassword, signOutEverywhere } from "@/lib/auth/actions";
import type { AccountState } from "@/lib/auth/types";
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
import { AuthField, AuthInput, FormError, SubmitButton } from "./form-bits";
import { NewPasswordFields, withMatchingPasswords } from "./password-fields";

// 包在模块这一层，每次画的时候都是同一个函数
const changePasswordForm = withMatchingPasswords(changePassword);

const sectionTitle = "font-serif text-lg font-medium tracking-wide";

export function AccountPanel({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(changePasswordForm, {} satisfies AccountState);

  useEffect(() => {
    if (state.saved) toast("密码改好了，别的设备都已退出登录");
  }, [state.saved]);

  return (
    <div className="flex max-w-md flex-col gap-10">
      <section className="flex flex-col gap-2">
        <h2 className={sectionTitle}>登录邮箱</h2>
        <p className="text-sm text-muted-foreground">{email}</p>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className={sectionTitle}>改密码</h2>
        <form action={formAction} className="flex flex-col gap-5">
          <AuthField id="current" label="当前密码">
            <AuthInput
              id="current"
              name="current"
              type="password"
              autoComplete="current-password"
              required
            />
          </AuthField>
          <NewPasswordFields />
          {state.error && <FormError>{state.error}</FormError>}
          {/* 按钮靠左，和上面的标签对齐 */}
          <div className="text-left">
            <SubmitButton pending={pending}>改密码</SubmitButton>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className={sectionTitle}>退出登录</h2>
        <SignOutEverywhere />
      </section>
    </div>
  );
}

/** 退出所有设备（包括现在这个）。点了先确认，确认了才真的退出。 */
function SignOutEverywhere() {
  const formId = "sign-out-everywhere";
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" className="self-start">
          退出所有设备
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>在所有设备上退出登录？</AlertDialogTitle>
          <AlertDialogDescription>
            这台设备也会退出。别人如果正用着你的账号，他那边会立刻进不去了。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* 按钮通过 form 属性关联到这个表单上，确认时提交 */}
        <form id={formId} action={signOutEverywhere} />
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction type="submit" form={formId}>
            退出所有设备
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
