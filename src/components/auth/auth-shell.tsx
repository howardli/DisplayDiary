// 登录、注册、找回密码、设密码这几个页面共用的外壳：名字和一句话放在这面暖色的墙上，表单在下面。
import { BrandMark } from "@/components/shared/brand-link";

/** heading 是这一页在做什么（“注册”“找回密码”）；登录页不用写。 */
export function AuthShell({ heading, children }: { heading?: string; children: React.ReactNode }) {
  return (
    // 不用卡片框起来：名字直接放在这面暖色的墙上，像推门进到自己的屋子
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <div className="flex w-full max-w-xs flex-col gap-10">
        <div className="flex flex-col items-center gap-4">
          {/* 名字上面是盒子里露出三样东西的记号，和左上角、手机主屏幕上的图标是同一个样子 */}
          <BrandMark className="size-10" />
          {/* 字距会在最后一个字后面多留一段，用缩进补回来，看起来才是居中的 */}
          <h1 className="indent-[0.3em] font-serif text-4xl font-medium tracking-[0.3em]">
            小物盒
          </h1>
          <p className="text-[13px] tracking-[0.2em] text-muted-foreground">
            把喜欢的物件，好好安放
          </p>
        </div>
        <div className="flex flex-col gap-8">
          {heading && (
            // 和上面“小物盒”同样的道理，字距后面多出来的一段用缩进补回来
            <h2 className="indent-[0.2em] font-serif text-xl font-medium tracking-[0.2em]">
              {heading}
            </h2>
          )}
          {children}
        </div>
      </div>
    </main>
  );
}

/** 表单还没到的时候先占着地方，免得它来了整块往下跳。 */
export function AuthFormFallback() {
  return <div className="h-64" aria-hidden="true" />;
}
