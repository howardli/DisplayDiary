// 左上角的名字“小物盒”，点它回首页。登录后的那条导航（components/layout/app-header.tsx）
// 和分享出去的公开页（src/app/s/[token]/page.tsx）都用，所以写一遍放在共用的小件里。
// 登录这几页标题上面的那个记号（components/auth/auth-shell.tsx）也是这里的。
import Link from "next/link";

/**
 * 盒子里露出三样东西的记号：和应用图标（public/icons）是同一个样子，只用金色的几笔画出来。
 * 指上去时里面的三样东西轻轻往上冒一点。只是给人看的，旁边就是名字，对读屏软件藏起来。
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" className={className}>
      <g className="transition-transform duration-500 ease-out group-hover:-translate-y-0.5">
        <rect x="5.25" y="9.5" width="4" height="7.5" rx="1.2" fill="var(--gold)" opacity="0.45" />
        <rect x="10" y="5.5" width="4" height="11.5" rx="1.2" fill="var(--gold)" opacity="0.8" />
        <rect x="14.75" y="8" width="4" height="9" rx="1.2" fill="var(--gold)" opacity="0.6" />
      </g>
      <path
        d="M3.5 17h17M5 17v1.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V17"
        stroke="var(--gold)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLink() {
  return (
    // 字距会在最后一个字后面多留一段，右边多留一点，看上去才是居中的
    <Link
      href="/"
      className="group mr-2 inline-flex items-center gap-2.5 rounded-full py-1 pr-3 outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <BrandMark className="size-6" />
      <span className="font-serif text-lg font-medium tracking-[0.25em]">小物盒</span>
    </Link>
  );
}
