"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(pointer: coarse)";

const subscribe = (onChange: () => void) => {
  const list = window.matchMedia(QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
};

const snapshot = () => window.matchMedia(QUERY).matches;

/**
 * 是不是主要靠触屏操作的设备，比如手机和平板。
 * 服务器上渲染时先当不是，到了浏览器里再按实际情况来，这样两边画出来的第一帧是一样的。
 */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
