// 分享链接打不开时显示的：分享被主人关掉了，或者藏品已经删了。
// 和别的页面“没有找到这个页面”说的不是一回事，所以这个路径下单独写一个。
import Link from "next/link";
import { messageShellClass } from "@/components/shared/page-bits";
import { Button } from "@/components/ui/button";

export default function ShareNotFound() {
  return (
    <main className={messageShellClass}>
      <h1 className="font-serif text-2xl font-medium tracking-wide">这个链接打不开了</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        分享已经关闭，或者这件藏品已经不在了。
      </p>
      <Button asChild>
        <Link href="/">回到小物盒</Link>
      </Button>
    </main>
  );
}
