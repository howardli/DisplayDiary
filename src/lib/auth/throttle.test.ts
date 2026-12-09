import { describe, expect, it } from "vitest";
import {
  failureMinutes,
  fullMinutes,
  isFull,
  isOver,
  lockMinutes,
  loginEmailKeys,
  refusalMinutes,
  throttledMessage,
  type ThrottleState,
} from "./throttle.ts";

const MINUTE = 60_000;

describe("限流的判断", () => {
  const now = 100 * MINUTE;
  const state = (count: number, resetAt: number): ThrottleState => ({ count, resetAt });

  it("记下这一次之后超了才算超：上限 30 次，第 30 次还行，第 31 次超了", () => {
    const limit = { limit: 30, ms: 10 * MINUTE };
    expect(isOver(limit, state(30, now))).toBe(false);
    expect(isOver(limit, state(31, now))).toBe(true);
  });

  it("已经满了、还没到清零的时候才拦着", () => {
    const limit = { limit: 5, ms: 15 * MINUTE };
    expect(isFull(limit, undefined, now)).toBe(false);
    expect(isFull(limit, state(4, now + MINUTE), now)).toBe(false);
    expect(isFull(limit, state(5, now + MINUTE), now)).toBe(true);
    // 到了清零的时间就不算满了
    expect(isFull(limit, state(5, now), now)).toBe(false);
  });

  it("按邮箱的三个窗口：任何一个满了都拦，要等的时间取最长的那个", () => {
    const none = [undefined, undefined, undefined];
    // 15 分钟的记了 3 次、1 小时的记了 9 次、一天的记了 12 次：都没满
    const under = [state(3, now + 5 * MINUTE), state(9, now + 20 * MINUTE), state(12, now + 3 * 60 * MINUTE)];
    // 15 分钟的满了，另外两个没满
    const first = [state(5, now + 5 * MINUTE), state(5, now + 20 * MINUTE), state(6, now + 3 * 60 * MINUTE)];
    // 1 小时的也满了：要等 20 分钟
    const second = [state(5, now + 5 * MINUTE), state(10, now + 20 * MINUTE), state(12, now + 3 * 60 * MINUTE)];

    expect(lockMinutes(none, now)).toBe(0);
    expect(lockMinutes(under, now)).toBe(0);
    expect(lockMinutes(first, now)).toBe(5);
    expect(lockMinutes(second, now)).toBe(20);
  });

  it("记下一次失败之后：刚到上限的那一次还是让它试的，超了才报", () => {
    const atLimit = [state(5, now + MINUTE), state(5, now + MINUTE), state(5, now + MINUTE)];
    const over = [state(6, now + 3 * MINUTE), state(11, now + 30 * MINUTE), state(12, now + 3 * 60 * MINUTE)];
    expect(failureMinutes(atLimit, now)).toBe(0);
    expect(failureMinutes(over, now)).toBe(30);
  });

  it("按来源记的那一条：超了才报", () => {
    const limit = { limit: 10, ms: 60 * MINUTE };
    expect(refusalMinutes(limit, state(10, now + MINUTE), now)).toBe(0);
    expect(refusalMinutes(limit, state(11, now + MINUTE + 1), now)).toBe(2);
  });

  it("先看一眼的那一条：满了就报，时间取到清零为止", () => {
    const limit = { limit: 300, ms: 60 * MINUTE };
    expect(fullMinutes(limit, state(300, now + 25 * MINUTE), now)).toBe(25);
    expect(fullMinutes(limit, state(299, now + 25 * MINUTE), now)).toBe(0);
  });

  it("不到一分钟按一分钟说", () => {
    const limit = { limit: 1, ms: MINUTE };
    expect(refusalMinutes(limit, state(2, now + 1), now)).toBe(1);
  });

  it("被拦住的话：按分钟说，够一个钟头说小时", () => {
    expect(throttledMessage(1)).toBe("试得太频繁了，请 1 分钟后再试");
    expect(throttledMessage(59)).toBe("试得太频繁了，请 59 分钟后再试");
    expect(throttledMessage(60)).toBe("试得太多了，请 1 小时后再试");
    expect(throttledMessage(90)).toBe("试得太多了，请 2 小时后再试");
  });

  it("键带着记在谁头上：三个窗口各一个", () => {
    expect(loginEmailKeys("a@b.co")).toEqual([
      "login-email:0:a@b.co",
      "login-email:1:a@b.co",
      "login-email:2:a@b.co",
    ]);
  });
});
