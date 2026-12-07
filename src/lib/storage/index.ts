// 图片存储的实例。接口在 storage.ts，第一版的实现在 local.ts（存在本地目录）。
// 带着扩展名、写成 index.ts，是因为目录导入的脚本要用 node 直接加载这个文件（scripts/lib/launchbox.mts 这些）。

import { createLocalStorage } from "./local.ts";
import type { Storage } from "./storage.ts";

let instance: Storage | undefined;

/**
 * 图片存储。第一版存在本地目录，以后换成 S3 兼容的云存储时只改这里。
 * DATA_DIR 环境变量可以改存放目录，测试时用它和开发数据隔开。
 */
export function getStorage(): Storage {
  instance ??= createLocalStorage(process.env.DATA_DIR ?? "data/media");
  return instance;
}
