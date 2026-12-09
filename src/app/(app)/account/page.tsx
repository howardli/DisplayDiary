import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeading, pageShellClass } from "@/components/shared/page-bits";
import { AccountPanel } from "@/components/auth/account-panel";
import { requireSession } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "账号",
};

// 账号页：现在登录的是哪个邮箱，改密码，退出所有设备。只有登录着才能看。
export default function AccountPage() {
  return (
    <Suspense fallback={null}>
      <AccountContent />
    </Suspense>
  );
}

// 这一页不读藏品，只认登录状态，所以不用 requestSpace。
// 读 cookie 要等到请求进来，所以放在 Suspense 里面；没登录时 requireSession 会把人送去登录页。
async function AccountContent() {
  await connection();
  const session = await requireSession();

  return (
    <main className={pageShellClass}>
      <PageHeading title="账号" />
      <AccountPanel email={session.email} />
    </main>
  );
}
