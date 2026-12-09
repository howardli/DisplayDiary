// 左上角的名字“小物盒”，点它回首页。登录后的那条导航（components/layout/app-header.tsx）
// 和分享出去的公开页（src/app/s/[token]/page.tsx）都用，所以写一遍放在共用的小件里。
import Link from "next/link";

export function BrandLink() {
  return (
    <Link
      href="/"
      className="mr-2 rounded-lg font-serif text-lg font-medium tracking-[0.25em] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      小物盒
    </Link>
  );
}
