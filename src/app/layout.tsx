import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: {
    default: "陈列日记",
    template: "%s · 陈列日记",
  },
  description: "陈列和管理你的藏品",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
  // 添加到 iPhone 的主屏幕之后，像原生应用一样全屏打开
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "陈列日记",
  },
};

// 状态栏和地址栏的颜色跟着主题走，和两种主题的背景色一致
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#18110e" },
    { media: "(prefers-color-scheme: light)", color: "#f8f4ea" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // 样式里开了平滑滚动。在这里声明一下，Next 在页面切换时才会暂时把它关掉，否则跳到新页面时是滚上去的
    <html lang="zh-CN" className="font-sans" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
        >
          {children}
          <Toaster position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
