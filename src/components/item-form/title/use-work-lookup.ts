"use client";

// 一边输入一边找已经录过的作品。标题输入框的联想列表和关联作品的输入框共用。
import { useEffect, useState } from "react";
import { fetchWorks } from "@/lib/api/lookup";
import { QUERY_MAX } from "@/lib/items/filters";
import type { WorkLookup } from "@/lib/items/types";

/**
 * 按 keyword 找作品，停下来 250 毫秒没有再输入才去查，免得每敲一个字都发一次请求。
 * 查到的结果记着是按哪个关键词查的：关键词变了，旧的结果就不再显示，等新结果的时候 loading 是 true。
 * enabled 是 false 时不去查，比如标题只读、或者输入的是一个链接。
 */
export function useWorkLookup(
  keyword: string,
  { template, exclude, enabled = true }: {
    // 只在这个模板的作品里找；不给就在所有模板里找
    template?: string;
    // 不列出来的那个作品，选关联时不列自己
    exclude?: string;
    enabled?: boolean;
  } = {},
): { works: WorkLookup[]; loading: boolean } {
  const [result, setResult] = useState<{ keyword: string; works: WorkLookup[] } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const found = await fetchWorks({ q: keyword.slice(0, QUERY_MAX), template, exclude });
      if (!cancelled) setResult({ keyword, works: found });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [keyword, template, exclude, enabled]);

  return {
    works: result?.keyword === keyword ? result.works : [],
    loading: enabled && result?.keyword !== keyword,
  };
}
