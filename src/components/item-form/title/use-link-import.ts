"use client";

// 贴进标题框的豆瓣链接怎么收录（见 title-picker.tsx）：请服务器把它收进公共目录（见 lib/api/catalog），
// 收好了就选上。收录到哪一步了记在这里，只记针对当时那个链接的：输入变了，旧的状态就不再显示。
import { useEffect, useRef, useState } from "react";
import type { EditionLookup } from "@/lib/items/types";
import { importFromDouban } from "@/lib/api/catalog";

/** 贴的豆瓣链接收到哪一步了。 */
export type LinkProgress =
  | { phase: "idle" }
  | { phase: "loading" }
  // retry：再试一次有意义（网络、服务器的问题）。豆瓣上没有、被拦了就不必了
  | { phase: "failed"; message: string; retry: boolean };

const IDLE: LinkProgress = { phase: "idle" };

/**
 * value 是输入框里的内容，ok 说的是它认不认得出一个书或唱片的条目。
 * 收好了就选它：给了 onImported 的，由它带着版本进表单（fresh 说的是这次才收进目录的）；没给就当成选了这个版本。
 */
export function useLinkImport({
  value,
  ok,
  onImported,
  onPickEdition,
}: {
  value: string;
  ok: boolean;
  onImported?: (edition: EditionLookup, fresh: boolean) => void;
  onPickEdition: (edition: EditionLookup) => void;
}) {
  // 收录到哪一步了，记着是针对当时那个链接的。输入变了，旧的状态就不再显示
  const [progress, setProgress] = useState<{ url: string; state: LinkProgress } | null>(null);
  // 用 ref 记着最新的输入框内容与请求代数：收录耗时几秒期间用户改了输入或另起了请求，旧结果一律丢弃
  const latestValue = useRef(value);
  const requestId = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    latestValue.current = value;
  }, [value]);

  const state: LinkProgress =
    ok && progress?.url === value ? progress.state : IDLE;

  // ---------- 贴豆瓣链接 ----------

  const start = async () => {
    if (!ok || inFlight.current) return;
    const url = value;
    const id = ++requestId.current;
    inFlight.current = true;
    setProgress({ url, state: { phase: "loading" } });
    try {
      const answer = await importFromDouban(url);
      // 期间输入已经变了或组件起了更新的请求，旧回调不再覆盖表单或跳页
      if (requestId.current !== id || latestValue.current !== url) return;
      if (answer.status === "imported" || answer.status === "existing") {
        // 收好了就选它。添加页给了 onImported 的，由它带着版本进表单
        const fresh = answer.status === "imported";
        if (onImported) onImported(answer.edition, fresh);
        else onPickEdition(answer.edition);
        return;
      }
      setProgress({
        url,
        state: {
          phase: "failed",
          message:
            answer.status === "not_found" ? "豆瓣上没有这个条目了，可能已经被删掉。" : answer.message,
          retry: answer.status === "error",
        },
      });
    } finally {
      if (requestId.current === id) inFlight.current = false;
    }
  };

  // 回车：没开始就开始收录，失败了还能再试的就再试一次。正在收录时回车不做别的
  const pressEnter = () => {
    if (inFlight.current) return;
    if (state.phase === "idle" || (state.phase === "failed" && state.retry)) {
      void start();
    }
  };

  return { state, start, pressEnter };
}
