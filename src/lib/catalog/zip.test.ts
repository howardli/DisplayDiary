import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Readable } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findZipEntry, readZipEntry, zipEntries } from "./zip.ts";

// 自己拼一个最小的 zip：每个文件一条文件头加数据，末尾是目录和总的登记。
// 字节的排布见 PKWARE 的规范（APPNOTE）：文件头 30 个字节、目录里的登记 46 个字节、末尾的登记 22 个字节。
function buildZip(files: [string, string][], { compress = true } = {}): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuffer = Buffer.from(name);
    const raw = Buffer.from(content);
    const data = compress ? deflateRawSync(raw) : raw;
    // 附加数据：读的时候要跳过它才是文件的内容
    const extra = Buffer.alloc(9, 1);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(compress ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(extra.length, 28);
    locals.push(local, nameBuffer, extra, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(compress ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + extra.length + data.length;
  }

  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, entries, end]);
}

const directoryOffset = (zip: Buffer) => zip.readUInt32LE(zip.length - 22 + 16);

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "display-diary-zip-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function write(name: string, buffer: Buffer) {
  const file = path.join(dir, name);
  await writeFile(file, buffer);
  return file;
}

async function text(stream: Readable) {
  let out = "";
  for await (const chunk of stream) out += chunk.toString();
  return out;
}

describe("读 zip 压缩包", () => {
  const files: [string, string][] = [
    ["Files.xml", "<LaunchBox />\n"],
    ["Platforms.xml", "<LaunchBox>\n  <Platform />\n</LaunchBox>\n"],
    [
      "Metadata.xml",
      "<?xml version=\"1.0\"?>\n<LaunchBox>\r\n  <Game>\r\n    <Name>时之笛</Name>\r\n  </Game>\r\n</LaunchBox>\n",
    ],
  ];
  const metadata = files[2][1];
  const zip = () => buildZip(files);

  it("目录在文件的末尾，不用读整个包就知道里面有哪些文件", async () => {
    const file = await write("Metadata.zip", zip());

    const entries = await zipEntries(file);

    expect(entries.map((entry) => [entry.name, entry.size])).toEqual(
      files.map(([name, content]) => [name, Buffer.byteLength(content)]),
    );
  });

  it("边读边解压，读出来就是文件原来的内容", async () => {
    const file = await write("Metadata.zip", zip());
    const entry = await findZipEntry(file, "Metadata.xml");
    if (!entry) throw new Error("没找到 Metadata.xml");

    const { stream, done } = readZipEntry(file, entry);

    expect(await text(stream)).toBe(metadata);
    await expect(done).resolves.toBeUndefined();
  });

  it("没压缩的文件照样读", async () => {
    const file = await write("Metadata.zip", buildZip([["Metadata.xml", metadata]], { compress: false }));
    const entry = await findZipEntry(file, "Metadata.xml");
    if (!entry) throw new Error("没找到 Metadata.xml");

    const { stream } = readZipEntry(file, entry);

    expect(await text(stream)).toBe(metadata);
  });

  it("解压出来的大小和登记的对不上，说明包不完整：报错，不悄悄读完", async () => {
    const broken = zip();
    // 把 Metadata.xml 登记的“解压后的大小”改大一个字节，读出来的就对不上了
    const record = broken.indexOf(Buffer.from("Metadata.xml"), directoryOffset(broken)) - 46;
    broken.writeUInt32LE(Buffer.byteLength(metadata) + 1, record + 24);
    const file = await write("Metadata.zip", broken);
    const entry = await findZipEntry(file, "Metadata.xml");
    if (!entry) throw new Error("没找到 Metadata.xml");

    const { stream, done } = readZipEntry(file, entry);
    await text(stream).catch(() => {});

    await expect(done).rejects.toThrow("不完整");
  });

  it("不是 zip 的文件、zip64 的包都明说读不了", async () => {
    const textFile = await write("Metadata.zip", Buffer.from("<LaunchBox />\n"));
    await expect(zipEntries(textFile)).rejects.toThrow("不是 zip 压缩包");

    const big = zip();
    big.writeUInt32LE(0xffffffff, big.length - 22 + 16);
    const zip64 = await write("Metadata.zip", big);
    await expect(zipEntries(zip64)).rejects.toThrow("zip64");
  });
});
