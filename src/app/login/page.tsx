import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFormFallback, AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { peekSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/safe-redirect";

export const metadata: Metadata = {
  title: "登录",
};

// 登录：邮箱加密码。注册、找回密码的入口也在这一页。
export default function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  return (
    <AuthShell>
      <Suspense fallback={<AuthFormFallback />}>
        <LoginGate searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

// 读 cookie 要等到请求进来，所以放在 Suspense 里面。
// 页面里一律通过 peekSession 读登录状态：表单提交后页面会在同一个请求里重新渲染，
// 那种情况下直接读 cookie 在开发模式下会报错。
async function LoginGate({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, params] = await Promise.all([peekSession(), searchParams]);
  const next = safeNextPath(params.next);

  if (session) redirect(next);

  return <LoginForm next={next} />;
}
