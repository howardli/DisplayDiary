import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Storage } from "./index";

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
  };
}
