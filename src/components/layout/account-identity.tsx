// 表头上的账号：显示现在登录的是哪个邮箱，点开到账号页。共用的电脑上换过人，一眼能看出现在是谁。
// 只负责画，不读登录状态；登录状态由 src/app/(app)/layout.tsx 读取后传进来。
import Link from "next/link";

export function AccountIdentity({ email }: { email: string }) {
  // 头像里放的是邮箱的第一个字，只给人看：邮箱本身就在旁边写着
  const initial = email.trim().charAt(0).toUpperCase() || "？";
  return (
    // 只在电脑上显示：手机上的表头放不下，账号收在“⋯”菜单里
    <Link
      href="/account"
      title="账号"
      className="group hidden max-w-56 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 sm:inline-flex"
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-full bg-gold/15 font-serif text-[13px] leading-none text-gold transition-colors group-hover:bg-gold/25"
      >
        {initial}
      </span>
      <span className="truncate">{email}</span>
    </Link>
  );
}
