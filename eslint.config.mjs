import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // 藏品图片要登录才能看，走不了 Next.js 自带的图片优化；
      // 服务器上传时已经生成好三档尺寸，所以直接用 img 配合 srcset。
      "@next/next/no-img-element": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 端到端测试另起的开发服务器的构建目录，以及测试产物
    ".next-e2e/**",
    "test-results/**",
    "playwright-report/**",
    // 开发工具的本地状态，和 .gitignore 里一样
    ".zcode/**",
  ]),
]);

export default eslintConfig;
