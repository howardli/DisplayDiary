// 带上扩展名是因为目录导入的脚本要用 node 直接加载这个文件。
import { createLocalStorage } from "./local.ts";

/** 存储里的一个文件：路径和字节数。 */
export interface StoredFile {
  key: string;
  size: number;
}

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** 存着的全部文件。清理库里没有记录的文件时用（见 scripts/media-prune.mts）。 */
  list(): AsyncIterable<StoredFile>;
}

let instance: Storage | undefined;

/**
 * 图片存储。第一版存在本地目录，以后换成 S3 兼容的云存储时只改这里。
 * DATA_DIR 环境变量可以改存放目录，测试时用它和开发数据隔开。
 */
export function getStorage(): Storage {
  instance ??= createLocalStorage(process.env.DATA_DIR ?? "data/media");
  return instance;
}
