"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { messageShellClass } from "@/components/shared/page-bits";

// 这一段里的页面渲染出错时显示的内容。
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className={messageShellClass}>
      <h1 className="font-serif text-2xl font-medium tracking-wide">页面出了点问题</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        数据都还在，多半是一时的故障。可以重试一次，或者先回到首页。
      </p>
      <div className="flex gap-2">
        <Button type="button" onClick={reset}>
          重试
        </Button>
        <Button variant="outline" asChild>
          <Link href="/">回到首页</Link>
        </Button>
      </div>
    </main>
  );
}
