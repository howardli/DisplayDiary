import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-col items-start gap-3 px-4 py-16">
      <h1 className="text-xl font-semibold">没有找到这个页面</h1>
      <p className="text-sm text-muted-foreground">
        它可能已经被删除了，或者地址写错了。
      </p>
      <Button asChild>
        <Link href="/">回到首页</Link>
      </Button>
    </main>
  );
}
