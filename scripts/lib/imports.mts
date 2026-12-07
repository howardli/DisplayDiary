// 架构检查要用的“读”：每个文件归哪个模块，源码里的导入、指令、引用到的包，函数有多长。给 scripts/check-architecture.mts 用。
// 读导入靠 TypeScript 自己的解析（和编译时用的是同一套），所以路径别名、省掉的扩展名都认得准。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** 仓库的根目录。 */
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** 每个文件归哪个“模块”。依赖表、导入写法都按它来说。 */
export function unitOf(file: string): string {
  const parts = file.split("/");
  const [top, a, b] = parts;
  if (top === "scripts") return a === "lib" ? "scripts/lib" : "scripts";
  if (top === "e2e") return "e2e";
  if (top !== "src") return top;
  if (a === "proxy.ts") return "proxy";
  if (a === "app" || a === "db" || a === "types") return a;
  if (a === "lib") return parts.length > 3 ? `lib/${b}` : "lib";
  // components/ui 是基础控件，components/<目录> 各是一个界面功能
  if (a === "components") return parts.length > 3 ? `components/${b}` : "components";
  return `src/${a}`;
}

/** 测试文件：挨着代码放的单元测试，和端到端测试。 */
export const isTest = (file: string) => /\.test\.tsx?$/.test(file) || file.startsWith("e2e/");

/** 一个导入的写法。 */
export interface Spec {
  text: string;
  // 编译后还在不在：`import type`、`import { type A }` 编译后不存在
  typeOnly: boolean;
}

/** 从一个源码文件里读出来的东西。 */
export interface FileInfo {
  file: string;
  unit: string;
  lines: number;
  client: boolean;
  useServer: boolean;
  serverOnly: boolean;
  // 指令在文件里的行号，用来看它是不是写在第一行
  directiveLines: number[];
  // 文件里有没有写数据库的调用
  writes: boolean;
  reexports: string[];
  // 解析得到的目标文件 → 写法
  imports: Map<string, Spec>;
  // 引用到的包
  packages: Set<string>;
}

/** 指令的那一行（use client、use server、server-only），带着它在文件里的行号（从 0 数）。 */
export function directives(text: string): { name: string; line: number }[] {
  const found: { name: string; line: number }[] = [];
  text.split("\n").forEach((raw, line) => {
    const bare = raw.replace(/["']/g, "").replace(/;$/, "").trimEnd();
    if (bare === "use client" || bare === "use server" || bare === "import server-only") {
      found.push({ name: bare, line });
    }
  });
  return found;
}

/** 写数据库的调用：接收的一方叫 db 或 tx 的 insert、update、delete、transaction、execute（中间可以换行）。 */
const WRITES = /\b(db|tx)\s*\.\s*(insert|update|delete|transaction|execute)\s*\(/;

/** 文件的第一行是不是这条指令（引号和分号的写法不限）。 */
const hasDirective = (text: string, name: string): boolean =>
  directives(text).some((found) => found.line === 0 && found.name === name);

const options: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.ReactJSX,
  allowImportingTsExtensions: true,
  allowJs: true,
  paths: { "@/*": ["./src/*"] },
  pathsBasePath: root,
};

const host: ts.ModuleResolutionHost = { ...ts.sys, getCurrentDirectory: () => root };
const cache = ts.createModuleResolutionCache(root, (p) => p, options);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".next", ".next-e2e", "test-results", "playwright-report"].includes(entry.name)) continue;
      walk(full, out);
    } else if (/\.(ts|tsx|mts|mjs|js)$/.test(entry.name)) {
      out.push(path.relative(root, full));
    }
  }
  return out;
}

function typeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false; // import "x" 的副作用导入
  if (clause.isTypeOnly) return true;
  if (clause.name) return false; // import X from
  const bindings = clause.namedBindings;
  if (!bindings) return false;
  if (!ts.isNamedImports(bindings)) return false; // import * as X
  return (
    bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)
  );
}

/** 读一个源码文件：它导入和再导出了什么、引用了哪些包、指令在第几行。file 是相对仓库根目录的路径。 */
export function readSource(file: string): FileInfo {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const imports = new Map<string, Spec>();
  const packages = new Set<string>();
  const reexports: string[] = [];
  const marks = directives(text);
  const absolute = path.join(root, file);
  const add = (literal: ts.StringLiteral, typeOnly: boolean) => {
    const spec = literal.text;
    if (spec.startsWith(".") || spec.startsWith("@/")) {
      const resolved = ts.resolveModuleName(spec, absolute, options, host, cache).resolvedModule;
      if (!resolved) return; // 样式这些不是代码的
      imports.set(path.relative(root, resolved.resolvedFileName), { text: spec, typeOnly });
    } else if (!spec.startsWith("node:")) {
      packages.add(spec);
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const literal = node.moduleSpecifier;
      if (ts.isStringLiteral(literal)) add(literal, typeOnlyImport(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const literal = node.moduleSpecifier;
      if (ts.isStringLiteral(literal)) {
        add(literal, node.isTypeOnly);
        if (!node.isTypeOnly) reexports.push(literal.text);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      add(node.arguments[0] as ts.StringLiteral, false);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      if (ts.isStringLiteral(node.argument.literal)) add(node.argument.literal, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  return {
    file,
    unit: unitOf(file),
    lines: text.split("\n").length - (text.endsWith("\n") ? 1 : 0),
    client: hasDirective(text, "use client"),
    useServer: hasDirective(text, "use server"),
    serverOnly: hasDirective(text, "import server-only"),
    directiveLines: marks.map((found) => found.line),
    writes: WRITES.test(text),
    reexports,
    imports,
    packages,
  };
}

/** src/ 和 scripts/ 下的源码文件，skip 说不要的除外。 */
export function sourceFiles(skip: (file: string) => boolean): Map<string, FileInfo> {
  const files = new Map<string, FileInfo>();
  for (const base of ["src", "scripts"]) {
    for (const file of walk(base)) {
      if (!skip(file)) files.set(file, readSource(file));
    }
  }
  return files;
}

/** 超过 maxLines 行的函数：`文件#名字` 和它有多少行。嵌在里面的函数各算各的。 */
export function longFunctions(
  file: string,
  maxLines: number,
): { name: string; lines: number }[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(root, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: { name: string; lines: number }[] = [];
  const line = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getEnd()).line -
    source.getLineAndCharacterOfPosition(node.getStart(source)).line +
    1;
  const nameOf = (node: ts.Node): string => {
    const named = node as ts.FunctionLikeDeclaration;
    if (named.name) return named.name.getText();
    const parent = node.parent;
    if (parent && ts.isVariableDeclaration(parent) && parent.name) return parent.name.getText();
    if (parent && ts.isPropertyAssignment(parent)) return parent.name.getText();
    return `<匿名@${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}>`;
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node)
    ) {
      if (node.body && line(node) > maxLines) {
        found.push({ name: `${file}#${nameOf(node)}`, lines: line(node) });
      }
      // 里面再套的函数各算各的，所以接着往下走
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
