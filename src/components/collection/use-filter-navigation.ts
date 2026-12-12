"use client";

// 筛选栏里和网址打交道的部分（见 filter-bar.tsx）。条件都记在网址上，改了条件就跳到新的网址，
// 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
import { useEffect, useState, useTransition } from "react";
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
  go: (patch: Patch, options?: { dropAttributeFilters?: boolean }) => void;
} {
  const router = useRouter();
  const path = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(filters.q ?? "");

  const params: SearchParams = Object.fromEntries(searchParams.entries());
  // 模板里的字段怎么筛，看选中的类别用的模板。它已经在服务器上合成好，跟着筛选条件一起给过来

  const go = (patch: Patch, options?: { dropAttributeFilters?: boolean }) =>
    startTransition(() => {
      router.push(changeUrl(path, params, patch, options));
    });

  // 停下来 300 毫秒没有再输入才去搜索
  useEffect(() => {
    if (search.trim() === (filters.q ?? "")) return;
    const timer = setTimeout(() => {
      startTransition(() => {
        router.push(changeUrl(path, params, { q: search.trim() || null, page: null }));
      });
    }, 300);
    return () => clearTimeout(timer);
    // params 每次渲染都是新对象，所以不放进依赖里，这里只需要跟着输入的内容走
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filters.q, path, router]);

  // 别处改了筛选条件，比如按了浏览器的后退，输入框跟着同步。
  // 这是 React 文档里推荐的“根据上一次渲染的结果调整状态”的写法。
  const [syncedQuery, setSyncedQuery] = useState(filters.q);
  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setSearch(filters.q ?? "");
  }

  return { path, params, pending, search, setSearch, go };
}
