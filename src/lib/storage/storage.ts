// 图片存储的接口：存、读、删、列出全部文件。实现在 local.ts，取实例用 index.ts 的 getStorage。
// 单独放一个文件，local.ts 和用到 Storage 类型的调用方都从这儿拿，谁也不用绕回 index.ts。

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
