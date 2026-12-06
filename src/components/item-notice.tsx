"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * 详情页上的一句说明：保存时系统替人做了什么（见 src/lib/items/save-note.ts），
 * 比如手填的那样东西其实之前录过，这一件归到了它下面。
 * 提示只要出现一次，所以顺手把网址上的参数去掉，刷新、回来都不会再看到它。
 */
export function ItemNotice({ text }: { text: string }) {
  const router = useRouter();
  // 开发模式下 React 会把挂载时的副作用跑两遍，页面重新显示时也会再跑，所以只认第一次
  const cleaned = useRef(false);

  useEffect(() => {
    if (cleaned.current) return;
    cleaned.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("note");
    router.replace(url.pathname + url.search, { scroll: false });
  }, [router]);

  return (
    <p role="status" className="rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed">
      {text}
    </p>
  );
}
