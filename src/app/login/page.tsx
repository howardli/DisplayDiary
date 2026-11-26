import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { peekSession } from "@/lib/auth";
import { safeNextPath } from "@/lib/safe-redirect";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "登录",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="text-2xl font-semibold tracking-wide">陈列日记</h1>
          <p className="text-sm text-muted-foreground">陈列和管理你的藏品</p>
        </div>
        {children}
      </div>
    </main>
  );
}

export default function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  return (
    <Suspense
      fallback={
        <Shell>
          <div className="h-28" />
        </Shell>
      }
    >
      <LoginGate searchParams={searchParams} />
    </Suspense>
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

  return (
    <Shell>
      <LoginForm
        next={next}
        passwordConfigured={Boolean(process.env.APP_PASSWORD_HASH)}
      />
    </Shell>
  );
}
