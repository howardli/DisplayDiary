// 表头上的账号：显示现在登录的是哪个邮箱，点开到账号页。共用的电脑上换过人，一眼能看出现在是谁。
import Link from "next/link";
import { peekSession } from "@/lib/auth/session";

// 读 cookie 要等到请求进来，所以调用方要把它放在 Suspense 边界里面（见 src/app/(app)/layout.tsx）。
export async function AccountIdentity() {
  const session = await peekSession();
  if (!session) return null;

  return (
    // 只在电脑上显示：手机上的表头放不下，账号收在“⋯”菜单里
    <Link
      href="/account"
      title="账号"
      className="hidden max-w-48 truncate rounded-full px-3 py-1 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 sm:block"
    >
      {session.email}
    </Link>
  );
}
