import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { peekSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/safe-redirect";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "登录",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    // 不用卡片框起来：名字直接放在这面暖色的墙上，像推门进到自己的屋子
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <div className="flex w-full max-w-xs flex-col gap-10">
        <div className="flex flex-col items-center gap-4">
          <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
          {/* 字距会在最后一个字后面多留一段，用缩进补回来，看起来才是居中的 */}
          <h1 className="indent-[0.3em] font-serif text-4xl font-medium tracking-[0.3em]">
            小物盒
          </h1>
          <p className="text-[13px] tracking-[0.2em] text-muted-foreground">
            把喜欢的物件，好好安放
          </p>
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
