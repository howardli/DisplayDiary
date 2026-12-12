"use client";

// 筛选栏里和网址打交道的部分（见 filter-bar.tsx）。条件都记在网址上，改了条件就跳到新的网址，
// 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SearchParams } from "@/lib/core/url";
import { changeUrl } from "@/lib/items/filters";
import type { ItemFilters } from "@/lib/items/types";
import type { Patch } from "./filter-model";

export function useFilterNavigation(filters: ItemFilters): {
  // 现在在哪一页
  path: string;
  // 网址上现在的全部参数
  params: SearchParams;
  pending: boolean;
  // 搜索框里的字。停下来一会儿没再输入才去搜，在那之前和网址上的可能不一样
  search: string;
  setSearch: (search: string) => void;
  setComposing: (composing: boolean) => void;
  go: (patch: Patch, options?: { dropAttributeFilters?: boolean }) => void;
} {
  const router = useRouter();
  const path = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(filters.q ?? "");
  const [composing, setComposing] = useState(false);

  const params: SearchParams = Object.fromEntries(searchParams.entries());
  // 防抖触发时要基于此刻最新的网址参数，避免覆盖 300ms 内刚改好的筛选/排序
  const paramsRef = useRef(params);
  useEffect(() => {
    paramsRef.current = params;
  });

  const go = (patch: Patch, options?: { dropAttributeFilters?: boolean }) =>
    startTransition(() => {
      router.push(changeUrl(path, paramsRef.current, patch, options));
    });

  // 停下来 300 毫秒没有再输入才去搜索；中文输入法拼字期间暂停触发，免得拿半截拼音发起整页请求
  useEffect(() => {
    if (composing) return;
    if (search.trim() === (filters.q ?? "")) return;
    const timer = setTimeout(() => {
      startTransition(() => {
        router.push(changeUrl(path, paramsRef.current, { q: search.trim() || null, page: null }));
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [search, composing, filters.q, path, router]);

  // 别处改了筛选条件，比如按了浏览器的后退，输入框跟着同步。
  // 这是 React 文档里推荐的“根据上一次渲染的结果调整状态”的写法。
  const [syncedQuery, setSyncedQuery] = useState(filters.q);
  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setSearch(filters.q ?? "");
  }

  return { path, params, pending, search, setSearch, setComposing, go };
}
