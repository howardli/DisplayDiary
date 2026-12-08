"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { mergeThingAction, type MergeState } from "@/lib/items/actions";
import type { MergeCandidate } from "@/lib/items/types";
import { workNames } from "@/lib/works/names";
import { Button } from "@/components/ui/button";

/**
 * 详情页上的一块提示：这件藏品挂的是自己录的东西，它可能就是已经有的哪几样（目录里的，或者这个空间以前录的）。
 * 一直挂着，点了“并过去”才并（见 src/lib/items/queries/merge.ts）；不点就一直是自己录的。
 * 并过去了页面会跟着刷新，提示就不再出来了，所以那一句结果留在这个组件自己的状态里：
 * 详情页要一直挂着这个组件（没东西可提示时什么都不显示），不然刷新时它自己先被卸掉了。
 */
export function MergeOffer({
  own,
  candidates,
}: {
  // 挂的自己录的那样东西。挂的不是自己录的时是 null
  own: { workId: string; title: string } | null;
  candidates: MergeCandidate[];
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<MergeState, FormData>(mergeThingAction, {});
  // 并过去了：服务器上的数据换了，让页面重新读一遍
  useEffect(() => {
    if (state.merged) router.refresh();
  }, [state.merged, router]);

  if (state.merged) {
    return (
      <p role="status" className="rounded-2xl bg-gold/10 px-4 py-3 text-sm leading-relaxed">
        {state.merged}
      </p>
    );
  }
  if (!own || candidates.length === 0) return null;

  return (
    <section aria-label="可能是已经有的东西" className="rounded-2xl bg-gold/10 px-4 py-3">
      <p className="text-sm font-medium leading-relaxed">
        你录的《{own.title}》，可能就是已经有的这样东西
      </p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        是的话点“并过去”：它名下的藏品都挂到那样东西下面，版本对得上的换成已有的版本。不是就不用管。
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {candidates.map((candidate) => {
          const names = workNames(candidate).join(" / ");
          return (
            <li
              key={candidate.workId}
              className="flex flex-col gap-2 rounded-xl bg-background/80 px-3 py-2 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-relaxed">
                  <span className="text-muted-foreground">
                    {candidate.source === "catalog" ? "目录里的" : "你以前录的"}
                    {candidate.byIsbn && "，ISBN 一样"}
                  </span>{" "}
                  《{candidate.title}》
                  {names && <span className="text-muted-foreground"> {names}</span>}
                </p>
                {candidate.summary && (
                  <p className="text-xs leading-relaxed text-muted-foreground">{candidate.summary}</p>
                )}
              </div>
              <form action={action} className="sm:shrink-0">
                <input type="hidden" name="own" value={own.workId} />
                <input type="hidden" name="target" value={candidate.workId} />
                <Button type="submit" size="sm" disabled={pending}>
                  并过去
                </Button>
              </form>
            </li>
          );
        })}
      </ul>
      {state.error && (
        <p role="alert" className="mt-2 text-xs leading-relaxed text-destructive">
          {state.error}
        </p>
      )}
    </section>
  );
}
