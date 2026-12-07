import Link from "next/link";
import { Button } from "@/components/ui/button";
import { messageShellClass } from "@/components/shared/page-bits";

export default function NotFound() {
  return (
    <main className={messageShellClass}>
      <h1 className="font-serif text-2xl font-medium tracking-wide">没有找到这个页面</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        它可能已经被删除了，或者地址写错了。
      </p>
      <Button asChild>
        <Link href="/">回到首页</Link>
      </Button>
    </main>
  );
}
