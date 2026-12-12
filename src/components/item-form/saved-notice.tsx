"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SAVED_PARAMS, TITLE_MAX } from "@/lib/add/flow";
import { firstParam, type SearchParams } from "@/lib/core/url";
import { parseSaveNote, saveNoteText } from "@/lib/items/save-note";

/**
 * “保存并再来一个”回到原来的入口时浮一条提示：上一件存好了，想看就能点回去。
 * 网址上带着刚存好的那一件（见 flow.ts 的 withSaved）才提示，params 是这一页的查询参数。
 * 保存时系统替人做了什么（填的这一版之前就有了，用的是它），提示里多一句（见 save-note.ts）。
 * 提示只要出现一次，所以顺手把网址上的参数去掉。
 */
export function SavedNotice({ params }: { params: SearchParams }) {
  const router = useRouter();
  // 记下最近一次弹过提示的藏品编号：开发模式下严格模式重复挂载、同一条不再弹；
  // 在同一张表单页连录多件时编号会换，每一件都照常弹出提示并清掉网址参数
  const shownId = useRef<string | null>(null);

  const itemId = firstParam(params[SAVED_PARAMS.id]);
  const title = firstParam(params[SAVED_PARAMS.title])?.slice(0, TITLE_MAX);

  useEffect(() => {
    if (!itemId || !title || shownId.current === itemId) return;
    shownId.current = itemId;

    const url = new URL(window.location.href);
    const note = parseSaveNote(url.searchParams.get(SAVED_PARAMS.note));
    for (const key of Object.values(SAVED_PARAMS)) url.searchParams.delete(key);
    router.replace(url.pathname + url.search, { scroll: false });

    // 同一个编号只会有一条提示，重复调用也只是更新它
    toast(`已保存《${title}》`, {
      id: `saved-${itemId}`,
      ...(note ? { description: saveNoteText(note) } : {}),
      action: {
        label: "查看",
        onClick: () => router.push(`/items/${itemId}`),
      },
    });
  }, [itemId, title, router]);

  return null;
}
