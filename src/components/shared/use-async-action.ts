"use client";

// 对话框、管理列表等地方调用服务器操作时共用的状态：是否正在提交、最近一条错误、兜底异常捕获。
// 盒子的弹窗（boxes/box-dialogs.tsx）和录入表单里的类别/模板管理都用它，不再各写一份 try/catch/pending。
import { useState } from "react";

/**
 * 执行一次异步操作，自动管 pending 和 error；操作抛错时记日志并给出兜底提示。
 * 返回值由调用方自行决定（通常是服务器操作的 ActionResult，抛错时交回 null）。
 */
export function useAsyncAction(fallbackError = "没有保存成功，请稍后再试") {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(
    work: () => Promise<T>,
    options?: { log?: string; fallback?: string },
  ): Promise<T | null> {
    setPending(true);
    setError(null);
    try {
      return await work();
    } catch (caught) {
      if (options?.log) console.error(options.log, caught);
      setError(options?.fallback ?? fallbackError);
      return null;
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    error,
    setError,
    clearError: () => setError(null),
    run,
  };
}
