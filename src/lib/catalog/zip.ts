// 读 zip 压缩包里的一个文件：边读边解压，不先把它整个解压到磁盘上。
// 只认最常见的写法：deflate 压缩或者没压缩、不到 4 GB。别的格式（zip64、别的压缩算法）直接报错，
// 让使用者自己解压出来再用。

import { createReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { Transform, type Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";

/** 压缩包里的一个文件。 */
export interface ZipEntry {
  name: string;
  // 0 是没压缩，8 是 deflate
  method: number;
  compressedSize: number;
  // 解压后的大小
  size: number;
  // 数据在压缩包里的起点
  offset: number;
}

// 各种记录开头的记号
const END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const DIRECTORY = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
const LOCAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const has = (buffer: Buffer, offset: number, marker: Buffer) =>
  buffer.subarray(offset, offset + marker.length).equals(marker);

/** 从文件的 offset 起读 length 个字节。 */
async function readBytes(handle: FileHandle, offset: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const { bytesRead } = await handle.read(buffer, read, length - read, offset + read);
    if (bytesRead === 0) break;
    read += bytesRead;
  }
  return buffer.subarray(0, read);
}

/**
 * 压缩包的目录：每个文件的名字、压缩方式和数据在哪。
 * 目录登记在文件的末尾，所以不用把整个包读一遍。
 */
export async function zipEntries(file: string): Promise<ZipEntry[]> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    // 末尾那条登记长 22 个字节，后面还可以跟一段备注，最长 65535 个字节
    const tailStart = Math.max(0, size - 22 - 0xffff);
    const tail = await readBytes(handle, tailStart, size - tailStart);
    const end = tail.lastIndexOf(END);
    if (end === -1 || end + 22 > tail.length) throw new Error(`${file} 不是 zip 压缩包`);
    const count = tail.readUInt16LE(end + 10);
    const directorySize = tail.readUInt32LE(end + 12);
    const directoryOffset = tail.readUInt32LE(end + 16);
    // zip64 把这几个数都写成各自最大的那个数；目录大小或偏移越界时拒绝分配缓冲
    if (directoryOffset === 0xffffffff || count === 0xffff) {
      throw new Error(`${file} 用的是 zip64 格式，脚本读不了，请自己解压出来再导入`);
    }
    if (directorySize > size || directoryOffset + directorySize > size) {
      throw new Error(`${file} 的压缩包目录大小越界，文件可能已损坏`);
    }
    const directory = await readBytes(handle, directoryOffset, directorySize);

    const entries: ZipEntry[] = [];
    let position = 0;
    while (position + 46 <= directory.length && has(directory, position, DIRECTORY)) {
      const localOffset = directory.readUInt32LE(position + 42);
      const nameLength = directory.readUInt16LE(position + 28);
      const name = directory.subarray(position + 46, position + 46 + nameLength).toString("utf8");
      // 文件夹也是一条登记，名字以 / 结尾，没有数据
      if (!name.endsWith("/")) {
        const local = await readBytes(handle, localOffset, 30);
        if (!has(local, 0, LOCAL)) throw new Error(`${file} 里的 ${name} 读不了`);
        entries.push({
          name,
          method: directory.readUInt16LE(position + 10),
          compressedSize: directory.readUInt32LE(position + 20),
          size: directory.readUInt32LE(position + 24),
          // 数据在它自己的文件头之后：头 30 个字节，再加上名字和附加数据
          offset: localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28),
        });
      }
      position +=
        46 + nameLength + directory.readUInt16LE(position + 30) + directory.readUInt16LE(position + 32);
    }
    return entries;
  } finally {
    await handle.close();
  }
}

/** 压缩包里叫这个名字的文件，没有时是 null。 */
export async function findZipEntry(file: string, name: string): Promise<ZipEntry | null> {
  return (await zipEntries(file)).find((entry) => entry.name === name) ?? null;
}

/**
 * 读压缩包里的一个文件。stream 是解压好的内容；done 在读完时兑现，
 * 包不完整、读不出来时它会出错，调用方拿它把自己那边等着读的代码叫醒。
 */
export function readZipEntry(file: string, entry: ZipEntry): { stream: Readable; done: Promise<void> } {
  // 顺手数一数解压出来多少字节，和登记的大小对不上就是这个包不完整
  let seen = 0;
  let failure: Error | null = null;
  const output = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length;
      // 解压字节一旦超过登记大小立刻中止，不等读完，防止异常/恶意压缩包撑爆内存
      if (seen > entry.size) {
        failure = new Error(`${file} 异常：${entry.name} 解压出来的大小超过登记值`);
        callback(failure);
        return;
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (seen !== entry.size) failure = new Error(`${file} 不完整：${entry.name} 解压出来的大小不对`);
      callback(failure);
    },
  });
  const done = new Promise<void>((resolve, reject) => {
    // 出过错的流有的还会再发一次“完了”，所以两边都看 failure
    output.on("finish", () => (failure ? reject(failure) : resolve()));
    output.on("error", (error) => {
      failure = error;
      reject(error);
    });
  });

  const compressed = createReadStream(file, {
    start: entry.offset,
    end: entry.offset + entry.compressedSize - 1,
  });
  let source: Readable;
  if (entry.method === 0) {
    source = compressed;
  } else if (entry.method === 8) {
    const inflate = createInflateRaw();
    // pipe 不会把错误带过去，要自己传，不然一头出了错另一头会一直等
    compressed.on("error", (error) => inflate.destroy(error));
    source = compressed.pipe(inflate);
  } else {
    throw new Error(`${file} 里的 ${entry.name} 用的是第 ${entry.method} 号压缩方式，脚本读不了`);
  }
  source.on("error", (error) => output.destroy(error));
  source.pipe(output);
  return { stream: output, done };
}
