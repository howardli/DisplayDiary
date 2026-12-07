import { AppHeader } from "@/components/layout/app-header";

// 登录之后的所有页面共用的外壳：顶上一条导航。
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <div className="flex-1">{children}</div>
    </div>
  );
}
