import { Suspense } from "react";
import { AccountIdentity } from "@/components/layout/account-identity";
import { AppHeader } from "@/components/layout/app-header";

// 登录之后的所有页面共用的外壳：顶上一条导航。
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader>
        {/* 现在登录的是谁要等到请求进来才知道：单独放在一个边界里，别拖住整条导航 */}
        <Suspense fallback={null}>
          <AccountIdentity />
        </Suspense>
      </AppHeader>
      <div className="flex-1">{children}</div>
    </div>
  );
}
