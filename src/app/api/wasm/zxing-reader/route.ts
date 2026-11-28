import { readFile } from "node:fs/promises";
import path from "node:path";

// 扫码要用的解码程序（WebAssembly），从自己这里给，不走第三方的 CDN。
// 解码库 barcode-detector 默认从 jsDelivr 下载，在国内不一定连得上。
// 它是一个公开的开源库，不是谁的数据，所以这个接口不用登录，也方便浏览器一直缓存。

// zxing-wasm 是 barcode-detector 用的解码库，这是它带的那一个文件。
// 地址直接拼出来，不用 require.resolve：打包工具会顺着它把这个文件当成代码去打包，然后出错。
// zxing-wasm 写在 package.json 的依赖里，npm 一定把它装在这个位置
const WASM_PATH = path.join(
  process.cwd(),
  "node_modules",
  "zxing-wasm",
  "dist",
  "reader",
  "zxing_reader.wasm",
);

let cached: Promise<Buffer> | null = null;

// 读一次就够了，文件不会变
const load = () => (cached ??= readFile(WASM_PATH));

export async function GET() {
  const body = await load();
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/wasm",
      // 网址上带着解码库的版本，库升级了网址也跟着变，所以可以一直缓存
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
