"use client";

import { useActionState, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { LinkIcon } from "lucide-react";
import { toast } from "sonner";
import { shareItemAction, type ShareState } from "@/lib/shares/actions";
import { sharePath } from "@/lib/shares/links";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/**
 * 详情页上的分享按钮（放在标题右边，见 item-body.tsx）。token 是这件藏品现在开着的分享，没在分享时是 null：
 * 分享着的时候按钮上写着“已分享”，一眼看得出哪一件正在分享。
 */
export function ShareItemButton({ itemId, token }: { itemId: string; token: string | null }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        {/* 正分享着的带一点金色：哪一件正在分享，一眼看得出 */}
        <Button
          variant="ghost"
          className={token ? "bg-gold/10 text-gold hover:bg-gold/15 hover:text-gold" : undefined}
        >
          <LinkIcon />
          {token ? "已分享" : "分享"}
        </Button>
      </DialogTrigger>
      {/* 弹窗关掉时里面的东西跟着卸掉，下次打开重新来：上一次留下的结果（“链接已关闭”）不会带到下一次 */}
      <DialogContent>
        <SharePanel itemId={itemId} token={token} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * 弹窗里的那一块：没在分享时是一句说明和“生成链接”；分享着的时候是链接、复制、看看别人看到的、关闭分享。
 * 要不要分享着，以页面交给它的 token 为准。刚改完、页面还没刷新完的那一下，先按服务器交回来的结果说
 * （改了以后页面会整体刷新，见 src/lib/shares/actions.ts 的 shareItemAction）。
 */
function SharePanel({ itemId, token }: { itemId: string; token: string | null }) {
  const [state, action, pending] = useActionState<ShareState, FormData>(shareItemAction, {});
  const current = state.stopped ? null : (state.token ?? token);

  return (
    // 让里面各块直接排在弹窗的格子里，间距和别的弹窗一样
    <form action={action} className="contents">
      <input type="hidden" name="id" value={itemId} />
      <DialogHeader>
        <DialogTitle>分享这件藏品</DialogTitle>
        <DialogDescription>
          知道链接的人不用登录，就能看到这一件的全部资料和照片，包括备注。
          {current ? "链接一直有效，直到你关掉它。" : "随时可以关掉。"}
        </DialogDescription>
      </DialogHeader>

      {current ? (
        <LinkBox token={current} />
      ) : (
        state.stopped && (
          <p role="status" className="rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed">
            链接已关闭，之前发出去的那个打不开了。
          </p>
        )
      )}

      {state.error && (
        <p role="alert" className="text-sm leading-relaxed text-destructive">
          {state.error}
        </p>
      )}

      <DialogFooter>
        {current ? (
          <>
            <Button type="submit" name="op" value="stop" variant="destructive" disabled={pending}>
              关闭分享
            </Button>
            <Button asChild variant="ghost">
              <Link href={sharePath(current)} target="_blank" rel="noopener noreferrer">
                看看别人看到的
              </Link>
            </Button>
          </>
        ) : (
          <Button type="submit" name="op" value="start" disabled={pending}>
            生成链接
          </Button>
        )}
      </DialogFooter>

      {current && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          关掉以后，之前发出去的链接就打不开了；再分享会是一个新的链接。
        </p>
      )}
    </form>
  );
}

// 站点的地址要到浏览器里才知道：开发时可能是局域网的地址，和 APP_URL 不一样。页面开着它不会变，所以没有可订阅的
const subscribeToNothing = () => () => {};
const siteOrigin = () => window.location.origin;
const notYetKnown = () => "";

/** 链接那一栏：点一下全选，旁边的按钮复制。 */
function LinkBox({ token }: { token: string }) {
  // 服务器上画的时候还不知道地址，先空着；到了浏览器里补上
  const origin = useSyncExternalStore(subscribeToNothing, siteOrigin, notYetKnown);
  const input = useRef<HTMLInputElement>(null);
  const url = `${origin}${sharePath(token)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("链接已复制");
    } catch {
      // 不是 https 的地址上（比如开发时用局域网访问）没有剪贴板接口：把链接全选出来，让人自己复制
      input.current?.select();
      toast("链接已选中，按 ⌘C 复制；手机上长按它复制");
    }
  };

  return (
    <div className="flex gap-2">
      <Input
        ref={input}
        aria-label="分享链接"
        readOnly
        value={url}
        // 点进去就全选，自己复制也方便
        onFocus={(event) => event.currentTarget.select()}
        // 回车不能提交表单：那会按到“关闭分享”
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        className="font-mono text-xs"
      />
      <Button type="button" variant="outline" className="shrink-0" onClick={() => void copy()}>
        复制链接
      </Button>
    </div>
  );
}
