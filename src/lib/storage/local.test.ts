import fs from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStorage } from "./local.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "display-diary-storage-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("本地文件存储", () => {
  it("写入后能读出同样的内容，子目录会自动建出来", async () => {
    const storage = createLocalStorage(root);
    const data = Buffer.from("图片内容", "utf8");

    await storage.put("abc/thumb.webp", data);

    expect(await storage.get("abc/thumb.webp")).toEqual(data);
  });

  it("文件不存在时返回 null，而不是报错", async () => {
    const storage = createLocalStorage(root);

    expect(await storage.get("missing/file.jpg")).toBeNull();
  });

  it("删除不存在的文件不报错", async () => {
    const storage = createLocalStorage(root);

    await expect(storage.delete("missing/file.jpg")).resolves.toBeUndefined();
  });

  it("删除后文件确实没了", async () => {
    const storage = createLocalStorage(root);
    await storage.put("a/b.txt", Buffer.from("x"));

    await storage.delete("a/b.txt");

    expect(await storage.get("a/b.txt")).toBeNull();
  });

  it("同一份内容写入新值后读到的是新值", async () => {
    const storage = createLocalStorage(root);
    await storage.put("f.txt", Buffer.from("旧"));
    await storage.put("f.txt", Buffer.from("新"));

    expect((await storage.get("f.txt"))?.toString()).toBe("新");
  });

  it("列得出存着的全部文件，连子目录里的，带着字节数；删掉的不再有", async () => {
    const storage = createLocalStorage(root);
    await storage.put("abc/thumb.webp", Buffer.from("缩略图"));
    await storage.put("abc/medium.webp", Buffer.from("中图！"));
    await storage.put("def/medium.webp", Buffer.from("x"));

    const listed = [];
    for await (const file of storage.list()) listed.push(file);
    expect(listed.sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      { key: "abc/medium.webp", size: Buffer.byteLength("中图！") },
      { key: "abc/thumb.webp", size: Buffer.byteLength("缩略图") },
      { key: "def/medium.webp", size: 1 },
    ]);

    await storage.delete("abc/thumb.webp");
    const left = [];
    for await (const file of storage.list()) left.push(file.key);
    expect(left.sort()).toEqual(["abc/medium.webp", "def/medium.webp"]);
  });

  it("拒绝写到根目录外面", async () => {
    const storage = createLocalStorage(root);
    const outside = path.join(root, "..", "escape.txt");

    await expect(storage.put("../escape.txt", Buffer.from("x"))).rejects.toThrow(
      "非法的存储路径",
    );
    await expect(storage.put(outside, Buffer.from("x"))).rejects.toThrow(
      "非法的存储路径",
    );
    // 越界的写入一次都不能成功
    await expect(
      fs.stat(path.join(root, "..", "escape.txt")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("读和删同样不允许越界", async () => {
    const storage = createLocalStorage(root);

    await expect(storage.get("../../etc/passwd")).rejects.toThrow("非法的存储路径");
    await expect(storage.delete("../x.txt")).rejects.toThrow("非法的存储路径");
  });
});
