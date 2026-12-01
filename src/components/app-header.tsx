"use client";

import { EllipsisIcon, LogOutIcon, MoonIcon, PlusIcon, SunIcon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { logout } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * 当前主题下该显示的图标：深色时是太阳（点一下换到浅色），浅色时是月亮。
 * 用样式控制谁显示，服务器和浏览器渲染出来的结果一样。
 */
function ThemeIcon() {
  return (
    <>
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </>
  );
}

function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={className}
      aria-label="切换深色和浅色"
      title="切换深色和浅色"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <ThemeIcon />
    </Button>
  );
}

/** 手机上“⋯”里面的菜单：换主题、退出登录。 */
function MoreMenu({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={className}
          aria-label="更多"
          title="更多"
        >
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <ThemeIcon />
          切换深色和浅色
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOutIcon />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 每个页面顶上的导航条。这里不读登录状态，所以页面一开始就能画出来。 */
export function AppHeader() {
  return (
    // 不画分隔线，只用一层半透明的底色和虚化，内容从下面滑过时像隔着一层纱
    <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-1 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="mr-2 rounded-lg font-serif text-lg font-medium tracking-[0.25em] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          陈列日记
        </Link>

        <div className="flex-1" />

        <Button variant="ghost" asChild className="-ml-1">
          <Link href="/add">
            <PlusIcon />
            录入
          </Link>
        </Button>
        {/* 电脑上换主题和退出登录是两个图标；手机上只留“录入”这一个动作，它们收进“⋯” */}
        <ThemeToggle className="hidden sm:inline-flex" />
        <form action={logout} className="hidden sm:block">
          <Button type="submit" variant="ghost" size="icon" aria-label="退出登录" title="退出登录">
            <LogOutIcon />
          </Button>
        </form>
        <MoreMenu className="sm:hidden" />
      </div>
    </header>
  );
}
