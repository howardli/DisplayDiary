"use client";

// 按邮件里的链接设密码的表单：注册的链接和找回密码的链接打开的都是它（src/app/set-password/page.tsx）。
import { useActionState } from "react";
import { setPassword } from "@/lib/auth/actions";
import type { SetPasswordState } from "@/lib/auth/types";
import { AuthLink, FormError, SubmitButton } from "./form-bits";
import { NewPasswordFields, withMatchingPasswords } from "./password-fields";

// 包在模块这一层，每次画的时候都是同一个函数
const formAction = withMatchingPasswords(setPassword);

/** token 是链接里带着的那个一次性令牌，藏在表单里交回去。 */
export function SetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(formAction, {} satisfies SetPasswordState);

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      <NewPasswordFields />

      {state.error && (
        <FormError>
          {state.error}
          {/* 链接过期了多半是这个原因：两条路都给出来，是哪一种链接由本人认 */}
          <span className="mt-2 block">
            注册的链接：<AuthLink href="/register">重新注册</AuthLink>
            <span className="mx-2" aria-hidden="true">
              ·
            </span>
            找回密码的链接：<AuthLink href="/forgot-password">重新申请</AuthLink>
          </span>
        </FormError>
      )}

      <SubmitButton pending={pending}>保存并登录</SubmitButton>
    </form>
  );
}
