import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

// 本地开发时用手机经局域网访问，这些地址必须加进白名单，否则开发服务器会拒绝请求。
const lanHostnames = Object.values(networkInterfaces())
  .flatMap((addresses) => addresses ?? [])
  .filter((address) => address.family === "IPv4" && !address.internal)
  .map((address) => address.address);

const nextConfig: NextConfig = {
  // 端到端测试会另起一个开发服务器，用不同的构建目录，两个服务器互不干扰。
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: lanHostnames,
  // 这两个包带原生或 WASM 代码，不参与打包，直接在 Node 里加载。
  serverExternalPackages: ["sharp", "heic-decode"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
      // 扫码用的解码库（zxing-wasm）带着一个 wasm 文件。按 WebAssembly 模块去处理它会出错，
      // 所以只把它当成一个普通文件。解码库实际从哪儿拿这个文件，由扫码那边的代码告诉它（src/lib/barcode/detector.ts）
      "**/zxing-wasm/dist/**/*.wasm": { type: "asset" },
    },
  },
};

export default nextConfig;
