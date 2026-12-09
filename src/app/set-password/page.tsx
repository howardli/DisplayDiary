import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthFormFallback, AuthShell } from "@/components/auth/auth-shell";
import { SetPasswordForm } from "@/components/auth/set-password-form";

export const metadata: Metadata = {
  title: "设置密码",
};

// 按邮件里的链接设密码：注册的链接和找回密码的链接打开的都是这一页，网址上带着那个一次性的令牌。
export default function SetPasswordPage({ searchParams }: PageProps<"/set-password">) {
  return (
    <AuthShell heading="设置密码">
      <Suspense fallback={<AuthFormFallback />}>
        <SetPasswordGate searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

// 读网址上的参数要等到请求进来，所以放在 Suspense 里面。
// 这里不读登录状态：重设密码的链接可能在另一台设备上点开，那台设备上正登录着别的账号也不要紧。
async function SetPasswordGate({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  if (!token) {
    return (
      <p role="alert" className="text-left text-sm leading-relaxed text-destructive">
        这个链接不完整，用不了。请回到邮件里重新点一次，或者
        <Link href="/forgot-password" className="mx-1 underline underline-offset-4">
          重新申请找回密码
        </Link>
        。
      </p>
    );
  }

  return <SetPasswordForm token={token} />;
}
