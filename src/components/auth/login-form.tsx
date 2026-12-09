"use client";

// 登录的表单：邮箱加密码。登录页（src/app/login/page.tsx）用。
import { useActionState, useState } from "react";
import { login } from "@/lib/auth/actions";
import { EMAIL_MAX } from "@/lib/auth/model";
import type { LoginState } from "@/lib/auth/types";
import { AuthField, AuthInput, AuthLink, FormError, SubmitButton } from "./form-bits";

/** next 是登录之后要回去的站内地址（登录页已经认过，只认站内的）。 */
export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(login, {} satisfies LoginState);
  // 邮箱框由这里管着值：React 19 在表单提交之后会把没管着的输入框清空，
  // 密码清掉正好，邮箱要是也清掉，输错一次密码的人就得从头再填一遍
  const [email, setEmail] = useState("");

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="next" value={next} />

      <AuthField id="email" label="邮箱">
        <AuthInput
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={EMAIL_MAX}
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </AuthField>
      <AuthField id="password" label="密码">
        <AuthInput
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </AuthField>

      {state.error && <FormError>{state.error}</FormError>}

      <SubmitButton pending={pending}>登录</SubmitButton>

      <nav className="flex justify-between text-sm">
        <AuthLink href="/register">注册</AuthLink>
        <AuthLink href="/forgot-password">忘记密码</AuthLink>
      </nav>
    </form>
  );
}
