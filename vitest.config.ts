import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // 默认的 5 秒对真去处理图片的那几个测试不够：机器忙的时候（比如几个 agent 同时在跑检查）会超时
    testTimeout: 20_000,
  },
});
