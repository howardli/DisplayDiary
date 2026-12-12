import { describe, expect, it } from "vitest";
import { MAX_QUEUE_DEPTH, QueueFullError, doubanPausedReason, oneAtATime } from "./throttle.ts";

describe("豆瓣现场收录串行队列与限流", () => {
  it("任务按顺序逐个执行，单个任务失败不阻塞后续任务", async () => {
    const trace: string[] = [];
    const first = oneAtATime(async () => {
      trace.push("start-1");
      await new Promise((resolve) => setTimeout(resolve, 10));
      trace.push("end-1");
      return 1;
    });
    const failed = oneAtATime(async () => {
      trace.push("fail-2");
      throw new Error("boom");
    });
    const third = oneAtATime(async () => {
      trace.push("run-3");
      return 3;
    });

    await expect(first).resolves.toBe(1);
    await expect(failed).rejects.toThrow("boom");
    await expect(third).resolves.toBe(3);
    expect(trace).toEqual(["start-1", "end-1", "fail-2", "run-3"]);
  });

  it("排队数达到 MAX_QUEUE_DEPTH 时立刻以 QueueFullError 拒绝", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending: Promise<unknown>[] = [];
    for (let i = 0; i < MAX_QUEUE_DEPTH; i++) {
      pending.push(oneAtATime(() => gate));
    }
    await expect(oneAtATime(async () => "overflow")).rejects.toBeInstanceOf(QueueFullError);
    release();
    await Promise.all(pending);
  });

  it("关闭环境变量 DOUBAN_LIVE_LOOKUP=0 时返回 off", () => {
    const prev = process.env.DOUBAN_LIVE_LOOKUP;
    try {
      process.env.DOUBAN_LIVE_LOOKUP = "0";
      expect(doubanPausedReason()).toBe("off");
    } finally {
      if (prev === undefined) delete process.env.DOUBAN_LIVE_LOOKUP;
      else process.env.DOUBAN_LIVE_LOOKUP = prev;
    }
  });
});
