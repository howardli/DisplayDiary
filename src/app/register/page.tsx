import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthFormFallback, AuthShell } from "@/components/auth/auth-shell";
import { EmailForm } from "@/components/auth/email-form";
import { signUp } from "@/lib/auth/actions";

export const metadata: Metadata = {
  title: "注册",
};

// 注册：只填邮箱，点了邮件里的链接再设密码。设了邀请码（环境变量 INVITE_CODE）的时候还要填邀请码。
export default function RegisterPage() {
  return (
    <AuthShell heading="注册">
      <Suspense fallback={<AuthFormFallback />}>
        <RegisterForm />
      </Suspense>
    </AuthShell>
  );
}

// 要不要填邀请码看的是运行时的环境变量，所以等真正的请求进来再读
async function RegisterForm() {
  await connection();
  return (
    <EmailForm
      action={signUp}
      submitLabel="注册"
      inviteRequired={Boolean(process.env.INVITE_CODE)}
      sentMessage="如果能收信，我们已经发了一封邮件，点里面的链接设置密码。没收到的话看看垃圾箱。"
    />
  );
}
