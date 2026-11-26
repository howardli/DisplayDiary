"use client";

import { LogOutIcon, MoonIcon, PlusIcon, SunIcon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { logout } from "@/app/login/actions";
import { Button } from "@/components/ui/button";

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    // 文字不随主题变化，这样服务器和浏览器渲染出来的结果一致；
    // 两个图标用样式控制谁显示。点击时才看当前是什么主题。
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="切换深色和浅色"
      title="切换深色和浅色"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  );
}

/** 每个页面顶上的导航条。这里不读登录状态，所以页面一开始就能画出来。 */
export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-2 px-4">
        <Link
          href="/"
          className="text-lg font-semibold tracking-wide outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          陈列日记
        </Link>

        <div className="flex-1" />

        <Button variant="ghost" asChild>
          <Link href="/items/new">
            <PlusIcon />
            <span className="hidden sm:inline">录入</span>
          </Link>
        </Button>
        <ThemeToggle />
        <form action={logout}>
          <Button type="submit" variant="ghost" size="icon" aria-label="退出登录" title="退出登录">
            <LogOutIcon />
          </Button>
        </form>
      </div>
    </header>
  );
}
