import { Suspense } from "react";
import { logout } from "@/app/login/actions";
import { requireSession } from "@/lib/auth";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="p-8">
      <Suspense fallback={<p className="text-muted-foreground">加载中…</p>}>
        <SignedIn />
      </Suspense>
    </main>
  );
}

async function SignedIn() {
  await requireSession();
  return (
    <div className="flex items-center gap-4">
      <p>已登录</p>
      <form action={logout}>
        <Button type="submit" variant="outline">
          退出登录
        </Button>
      </form>
    </div>
  );
}
