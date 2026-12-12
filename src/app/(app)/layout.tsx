import { Suspense } from "react";
import { AccountIdentity } from "@/components/layout/account-identity";
import { AppHeader } from "@/components/layout/app-header";
import { peekSession } from "@/lib/auth/session";

// 读 cookie 要等到请求进来，单独放在 Suspense 边界里，不拖住整条导航
async function SessionIdentity() {
  const session = await peekSession();
  return session ? <AccountIdentity email={session.email} /> : null;
}

// 登录之后的所有页面共用的外壳：顶上一条导航。
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader>
        <Suspense fallback={null}>
          <SessionIdentity />
        </Suspense>
      </AppHeader>
      <div className="flex-1">{children}</div>
    </div>
  );
}
