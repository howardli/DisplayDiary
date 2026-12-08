"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * 详情页上的一句说明：保存时系统替人做了什么（见 src/lib/items/save-note.ts），
 * 比如在已有的东西下自己填的版本其实之前就有了，用的是它。
 * 网址上的参数只是把这一句带过来，到了就去掉，刷新、回来都不会再看到。
 * 去掉参数页面会跟着重新渲染，所以这一句留在本地状态里，不跟着参数一起没了；
 * 详情页要一直挂着这个组件（没带参数时什么都不显示），不然重新渲染时它自己先被卸掉了。
 */
export function ItemNotice({ text }: { text: string | undefined }) {
  const router = useRouter();
  // 开发模式下 React 会把挂载时的副作用跑两遍，页面重新显示时也会再跑，所以只认第一次
  const cleaned = useRef(false);
  // 挂上的时候网址上带着哪一句，就一直显示哪一句
  const [shown] = useState(text);

  useEffect(() => {
    if (cleaned.current) return;
    cleaned.current = true;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("note")) return;
    url.searchParams.delete("note");
    router.replace(url.pathname + url.search, { scroll: false });
  }, [router]);

  if (!shown) return null;

  return (
    <p role="status" className="rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed">
      {shown}
    </p>
  );
}
