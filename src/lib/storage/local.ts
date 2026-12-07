import { mkdir, opendir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Storage, StoredFile } from "./storage.ts";

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

/** 把文件存在本地磁盘上，每个 key 对应一个文件。 */
export function createLocalStorage(root: string): Storage {
  const base = path.resolve(root);

  const resolve = (key: string) => {
    const target = path.resolve(base, key);
    // 键里不允许出现 ../ 之类的写法，免得写到根目录外面去。
    if (!target.startsWith(base + path.sep)) {
      throw new Error(`非法的存储路径：${key}`);
    }
    return target;
  };

  // 一个目录里的文件，子目录里的也在里面。dir 是它相对根目录的路径，根目录自己时是空串
  const walk = async function* (dir: string): AsyncIterable<StoredFile> {
    const handle = await opendir(dir ? path.join(base, dir) : base);
    for await (const entry of handle) {
      const key = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) yield* walk(key);
      // 别的都不是存进来的文件：符号链接、系统自己放的东西（.DS_Store 是普通文件，照列出来，调用方按路径认）
      else if (entry.isFile()) {
        yield { key, size: (await stat(path.join(base, key))).size };
      }
    }
  };

  return {
    async put(key, data) {
      const target = resolve(key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    },

    async get(key) {
      try {
        return await readFile(resolve(key));
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async delete(key) {
      await rm(resolve(key), { force: true });
    },

    list: () => walk(""),
  };
}
