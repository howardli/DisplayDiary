"use client";

// 联想列表最上面的那一行：“从豆瓣收录”。输入的是书或唱片的条目页地址时才有，见 title-picker.tsx。
import { Link2Icon, Loader2Icon } from "lucide-react";
import type { DoubanKind, DoubanLink } from "@/lib/catalog/douban/link";
import { rowClass } from "./suggest-rows";
import type { LinkProgress } from "./use-link-import";

const KIND_NOUN: Record<DoubanKind, string> = { book: "这本书", music: "这张唱片" };

/**
 * 收录的那一行。还没开始时点一下开始（见 use-link-import），正在收录时转圈；
 * 收失败了说明为什么，再试一次有意义的话给“再试一次”。
 */
export function LinkImportRow({
  link,
  state,
  onStart,
}: {
  link: DoubanLink;
  state: LinkProgress;
  onStart: () => void;
}) {
  if (state.phase === "failed") {
    return (
      <li className="flex flex-col gap-1 px-2 py-2 leading-relaxed text-muted-foreground">
        <span>{state.message}</span>
        {state.retry && (
          <button
            type="button"
            onMouseDown={(event) => {
              event.preventDefault();
              void onStart();
            }}
            className="self-start rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            再试一次
          </button>
        )}
      </li>
    );
  }
  const busy = state.phase === "loading";
  return (
    <li role="option" aria-selected={false}>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onMouseDown={(event) => {
          event.preventDefault();
          if (!busy) void onStart();
        }}
        className={rowClass}
      >
        {/* 和别处的小封面同样大的一块：收录好了它就变成封面 */}
        <span className="flex h-11 w-8 shrink-0 items-center justify-center rounded bg-foreground/[0.05] text-muted-foreground">
          {busy ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : (
            <Link2Icon className="size-4" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium">
            {busy ? "正在从豆瓣收录…" : `从豆瓣收录${KIND_NOUN[link.kind]}`}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {busy ? "要去一趟豆瓣，大约等几秒" : "收进目录，以后搜得到"}
          </span>
        </span>
      </button>
    </li>
  );
}
