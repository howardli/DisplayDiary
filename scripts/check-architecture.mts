// 架构检查：按规则核对代码的目录和依赖，守住 AGENTS.md 里写的那几条约定。
// 有不合格的地方退出码是 1，改完代码跑一遍（npm run check:arch），看着它清零。
//
//   npm run check:arch             报出不合格的地方
//   npm run check:arch -- --graph  另外打印模块之间实际的依赖，改了目录之后对照着更新依赖表
//
// 查的是这七件事，规则都写在下面的“规则”一节里：
//   1. 导入和指令的写法：哪些目录用相对路径带扩展名，哪些用 @/ 别名；指令写在第一行；"use server" 只放在 src/lib/<领域>/actions.ts；
//   2. 模块之间谁可以依赖谁（一张表，含 components/ui、components/shared 窄边界及 app 不直接碰 db），文件之间不许有环；
//   3. 浏览器和界面组件里的代码碰不到只能在服务器上跑的代码（server-only 和服务端包）；
//   4. 文件有多长、函数有多长；
//   5. 一个符号只从定义它的文件导出，不在别的文件再导出一次（lib、db、components）；
//   6. 写数据库的代码放哪儿：各模块的 mutations.ts、保存藏品的最后一步、公共目录；
//   7. 脚本要用 node 直接加载的那部分，真的用 node 加载得起来；
//   8. 预制的模板（书籍、唱片、游戏）不是另一种东西：应用代码里不写死它们的编号。
//
// 读源码（导入、指令、函数长度）在 scripts/lib/imports.mts 里，靠 TypeScript 自己的解析，和编译时用的是同一套。

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isTest,
  longFunctions,
  root,
  sourceFiles,
  type FileInfo,
} from "./lib/imports.mts";

// ---------- 规则 ----------
// 每条规则是一个函数，查出来的问题带着规则的名字，输出时按它归堆（见下面的“检查”一节）。

/** 用相对路径、带着扩展名的目录：scripts/ 要用 node 直接加载这些文件，浏览器组件要加载其中不带 server-only 的那部分。 */
const NATIVE = /^(lib|db|scripts|types)/;

/** 没归到模块里的：直接放在 src/lib 或 src/components 根下的文件。 */
const STRAY = /^(lib|components)$/;

const LIB = (name: string) => `lib/${name}`;
const EVERY_LIB = [
  "core", "storage", "images", "templates", "tags", "categories", "works", "media", "auth", "spaces",
  "add", "api", "catalog", "items", "areas", "shares",
].map(LIB);

/**
 * 模块依赖表：左边的可以依赖右边的，值导入和 `import type` 都算。
 * 类型反过来依赖了，说明两边共用的那一块放错了地方，挪到更低的模块去。
 * 表上没有的依赖不许有。要加一条先想清楚方向：被依赖的一方不该反过来知道依赖它的一方，
 * 所以新加的只能指向比它更靠下的；两个模块互相要用对方的东西时，把那一块挪到更低的地方去。
 */
const ALLOWED: Record<string, readonly string[]> = {
  // 基础：谁也不依赖
  "lib/core": [],
  db: [],
  "lib/storage": [],
  "lib/images": [],
  "lib/tags": ["db"],
  "lib/works": ["lib/templates"],
  "lib/templates": ["lib/core", "db", "lib/tags", "lib/spaces"],
  "lib/categories": ["db", "lib/core", "lib/templates", "lib/spaces"],
  "lib/media": ["db", "lib/images", "lib/storage"],
  // 帐号和登录：注册、找回密码要发邮件，地址和站内路径从 core 拿
  "lib/auth": ["db", "lib/core", "lib/mail"],
  // 发邮件：一个接口，两种实现（SMTP、写成本地文件），谁也不依赖
  "lib/mail": [],
  // 认登录状态、找这个人的空间：各处的服务器操作（actions.ts）都靠它
  "lib/spaces": ["db", "lib/auth"],
  "lib/add": [],
  "lib/api": ["lib/items"],
  // 公共目录：读外部的资料，写进库
  "lib/catalog": ["db", "lib/core", "lib/templates", "lib/works", "lib/images", "lib/storage"],
  // 藏品：把模板、类别、标签、作品、图片都用在一件东西上
  "lib/items": [
    "db", "lib/core", "lib/templates", "lib/tags", "lib/categories", "lib/works", "lib/media",
    "lib/images", "lib/spaces", "lib/add",
  ],
  // 盒子里放的是藏品
  "lib/areas": [
    "db", "lib/core", "lib/templates", "lib/categories", "lib/items", "lib/spaces",
  ],
  // 分享链接：凭链接看一件藏品。令牌用 auth 的 newToken 生成，服务器操作靠 spaces 认登录；只认表结构，不依赖 items
  "lib/shares": ["db", "lib/core", "lib/auth", "lib/spaces"],
  // 界面：基础控件（ui）和各处共用的小件（shared）各自有更窄的边界，不沾业务领域；
  // 其余 components/<功能> 沿用 components 这一行，功能之间不互相 import（见 AGENTS.md）
  "components/ui": ["lib/core"],
  "components/shared": ["components/ui", "lib/core", "lib/images"],
  components: ["components/ui", "components/shared", ...EVERY_LIB],
  // 路由：页面、接口都从这儿接线，不直接碰数据库（db），通过领域读写数据
  app: ["components/*", ...EVERY_LIB],
  // 路由之前的乐观检查：登录状态的 cookie 名字，分享出去的公开页所在的路径（不用登录）
  proxy: ["lib/auth", "lib/shares"],
  // 服务器启动时检查配置：发邮件的配置、站点的地址、会话密钥
  instrumentation: ["lib/mail", "lib/core", "lib/auth"],
  // 脚本：只拿领域里 node 能直接加载的那部分
  scripts: [
    "scripts/lib", "db", "lib/storage", "lib/images", "lib/templates", "lib/works", "lib/catalog",
  ],
  "scripts/lib": ["db", "lib/works", "lib/catalog"],
};

/** 浏览器里的代码不许导入的包：Node 自带的，或者带着原生代码、只能在服务器上跑的。 */
const SERVER_PACKAGES =
  /^(node:|fs$|path$|crypto$|os$|util$|http$|https$|zlib$|stream$|readline$|child_process$|sharp$|heic-decode$|cheerio$|postgres$|drizzle-orm|iron-session$|nodemailer$|server-only$)/;

/** 文件最多多少行，按目录。测试、迁移和生成的基础控件不查。 */
const FILE_MAX: Record<string, number> = {
  lib: 400,
  db: 500,
  components: 400,
  app: 350,
  scripts: 650,
};

/** 函数最多多少行。没有例外：长了就拆。 */
const FUNCTION_MAX = 150;

/**
 * 预制的三个模板的编号，写死在引号里的样子。应用代码（src/ 下）里只许两个地方写它：
 * 定义它们的 src/lib/templates/built-in.ts，和往公共目录里导资料的 src/lib/catalog/（各个来源认自己写的是哪个模板）。
 * 别处一律读定义里的数据（TemplateDef），不按编号分支：预制的模板只是定义写在前面、不能删的普通模板，
 * 自己建的类别和它走同一套。脚本不查：演示数据、导入命令本来就按类别写。
 */
const PRESET_ID = /["'](book|music|game)["']/;
const mayNamePresets = (file: string) =>
  file === "src/lib/templates/built-in.ts" || file.startsWith("src/lib/catalog/");

/** 写数据库的函数可以放在哪：各模块的 mutations.ts、保存藏品的最后一步、公共目录（脚本往里导资料）。 */
const canWrite = (file: string) =>
  path.basename(file) === "mutations.ts" ||
  file === "src/lib/items/save/write.ts" ||
  file.startsWith("src/lib/catalog/");

/** 文件长度的上限按“区”定：lib/ 下所有模块一个标准，components/ 下所有功能一个标准。 */
function zoneOf(unit: string): string {
  if (unit === "lib" || unit.startsWith("lib/")) return "lib";
  if (unit === "components" || unit.startsWith("components/")) return "components";
  return unit;
}

/** 查函数长度的区：脚本和应用代码都查。 */
const FUNCTION_ZONES = new Set(["lib", "app", "components", "scripts"]);

const isSkipped = (file: string) =>
  file.includes("/migrations/") ||
  file.endsWith(".d.ts") ||
  file.startsWith("src/components/ui/") ||
  file.startsWith("e2e/") ||
  // shadcn 的 CLI 登记的别名占位，没有人引用（见文件里的说明）
  file === "src/lib/utils.ts";

/** from 这个模块能不能依赖 to。表里写着 `components/*` 的是“其中任何一个”。 */
function allows(from: string, to: string): boolean {
  // 表里单独列出来的（如 components/ui、components/shared）只认它自己那一行；
  // 其余的 components/<功能> 沿用 components 那一行，功能之间不互相 import
  const list =
    from in ALLOWED
      ? ALLOWED[from]
      : from.startsWith("components/")
        ? ALLOWED.components
        : [];
  return (
    list.length > 0 &&
    list.some((entry) => {
      if (!entry.endsWith("/*")) return entry === to;
      const base = entry.slice(0, -1);
      return to === base || to.startsWith(base);
    })
  );
}

// 给 node 跑的一小段：从标准输入读 [[文件, 地址]]，一个一个加载，加载不了的打一行“文件<TAB>第一行报错”
const LOADER = `
import { readFileSync } from "node:fs";
for (const [file, url] of JSON.parse(readFileSync(0, "utf8"))) {
  try { await import(url); } catch (error) { console.log(file + "\\t" + String(error.message).split("\\n")[0]); }
}
`;

// ---------- 检查 ----------

interface Problem {
  // 规则的名字，输出时按它归堆
  rule: string;
  // 哪个文件、违反了什么、该改成什么
  message: string;
}

/** 一个规则查出来的问题。 */
function collector() {
  const list: Problem[] = [];
  const fail = (rule: string, message: string) => {
    list.push({ rule, message });
  };
  return { list, fail };
}

function checkImports(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 1. 导入和指令的写法
  for (const info of files.values()) {
    if (info.directiveLines.some((line) => line !== 0)) {
      fail("指令位置", `${info.file}：指令（"use client"、"use server"、import "server-only"）写在第一行，说明注释跟在后面`);
    }
    if (info.useServer && !/^src\/lib\/[^/]+\/actions\.ts$/.test(info.file)) {
      fail("服务器操作位置", `${info.file}："use server" 只放在 src/lib/<领域>/actions.ts`);
    }
    const native = NATIVE.test(info.unit);
    for (const [target, spec] of info.imports) {
      const ext = path.extname(spec.text);
      if (spec.text.startsWith("@/")) {
        if (native) fail("导入写法", `${info.file}：这里不用 @/ 别名，写相对路径：${spec.text}`);
        else if (ext) fail("导入写法", `${info.file}：@/ 别名后面不带扩展名：${spec.text}`);
      } else if (native) {
        if (!/^\.(ts|tsx|mts|mjs|js)$/.test(ext)) {
          fail("导入写法", `${info.file}：这里的相对路径要带着扩展名：${spec.text}`);
        }
      } else {
        if (ext) fail("导入写法", `${info.file}：这里不带扩展名：${spec.text}`);
        if (path.dirname(target) !== path.dirname(info.file)) {
          fail("导入写法", `${info.file}：跨目录的用 @/ 别名：${spec.text}`);
        }
      }
    }
  }
  return list;
}

function checkDependencies(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 2. 模块依赖表；顺手记下文件之间的依赖，找环用
  const edges = new Map<string, Set<string>>();
  for (const info of files.values()) {
    if (isTest(info.file)) continue;
    const mine = new Set<string>();
    edges.set(info.file, mine);
    if (STRAY.test(info.unit)) {
      fail("归位", `${info.file}：直接放在 ${info.unit === "lib" ? "src/lib" : "src/components"}/ 下，归到一个模块（子目录）里去`);
    }
    for (const target of info.imports.keys()) {
      const to = files.get(target);
      if (!to || isTest(to.file)) continue;
      mine.add(target);
      if (to.unit === info.unit) continue;
      if (!allows(info.unit, to.unit)) {
        fail("依赖", `${info.file} → ${target}：${info.unit} 不该依赖 ${to.unit}（见依赖表）`);
      }
    }
  }

  // 文件之间的环：从一个文件出发顺着依赖走，能回到自己的就是（类型导入也算在依赖里）
  const state = new Map<string, number>();
  const stack: string[] = [];
  const cycle = (file: string): void => {
    state.set(file, 1);
    stack.push(file);
    for (const next of edges.get(file) ?? []) {
      if ((state.get(next) ?? 0) === 0) cycle(next);
      else if (state.get(next) === 1) {
        const from = stack.indexOf(next);
        fail("环", [...stack.slice(from), next].join(" → "));
      }
    }
    stack.pop();
    state.set(file, 2);
  };
  for (const file of edges.keys()) if ((state.get(file) ?? 0) === 0) cycle(file);
  return list;
}

function checkBrowserBoundary(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 3. 浏览器里的代码碰不到只能在服务器上跑的
  // 连类型也不从 server-only 的文件里拿：共用的事先在 types.ts 里定义好（见约定第 3 条）。
  // 领域和界面里不标 server-only 的文件都可能被浏览器加载，所以不只是 "use client" 的才查；
  // server-only 的和 "use server" 的（服务器操作）本来就在服务器上跑，不受这条限制。
  for (const info of files.values()) {
    if (isTest(info.file) || info.serverOnly || info.useServer) continue;
    const isComponent = info.unit === "components" || info.unit.startsWith("components/");
    const shared = info.unit === "lib" || info.unit.startsWith("lib/") || isComponent || info.client;
    if (!shared) continue;
    for (const target of info.imports.keys()) {
      if (files.get(target)?.serverOnly) {
        fail("浏览器边界", `${info.file} → ${target}：这个文件属于共享代码或界面组件，不从 server-only 的文件里导入，连类型也不`);
      }
    }
    if (isComponent) {
      for (const spec of info.packages) {
        if (SERVER_PACKAGES.test(spec)) {
          fail("浏览器边界", `${info.file}：界面组件不导入只能在服务器上用的 ${spec}`);
        }
      }
    }
  }
  const reached = new Map<string, string>();
  const queue: string[] = [];
  for (const info of files.values()) {
    if (info.client) {
      reached.set(info.file, info.file);
      queue.push(info.file);
    }
  }
  for (const file of queue) {
    const info = files.get(file)!;
    // 服务器操作（"use server" 的文件）是浏览器调用的接口：浏览器拿到的只是一个编号，它的实现和依赖都留在服务器上
    if (info.useServer) continue;
    if (info.serverOnly) {
      fail("浏览器边界", `${file}：浏览器里的代码（从 ${reached.get(file)} 导入过来）碰到了 server-only 的文件`);
      continue;
    }
    for (const spec of info.packages) {
      if (SERVER_PACKAGES.test(spec)) {
        fail("浏览器边界", `${file}：浏览器里的代码（从 ${reached.get(file)} 导入过来）导入了只能在服务器上用的 ${spec}`);
      }
    }
    for (const [target, spec] of info.imports) {
      // 不查的文件（基础控件这些）不在 files 里，走到它们就停
      if (spec.typeOnly || reached.has(target) || !files.has(target)) continue;
      reached.set(target, file);
      queue.push(target);
    }
  }
  return list;
}

function checkLengths(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 4. 文件和函数有多长
  for (const info of files.values()) {
    if (isTest(info.file)) continue;
    const zone = zoneOf(info.unit);
    const max = FILE_MAX[zone];
    if (max !== undefined && info.lines > max) {
      fail("文件长度", `${info.file}：${info.lines} 行，超过 ${max} 行，按职责拆开`);
    }
    if (FUNCTION_ZONES.has(zone)) {
      for (const { name, lines } of longFunctions(info.file, FUNCTION_MAX)) {
        fail("函数长度", `${name}：${lines} 行，超过 ${FUNCTION_MAX} 行，拆成几步`);
      }
    }
  }
  return list;
}

function checkReexports(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 5. 不在别的文件再导出一次
  for (const info of files.values()) {
    for (const spec of info.reexports) {
      if (info.unit.startsWith("lib") || info.unit === "db" || info.unit.startsWith("components")) {
        fail("再导出", `${info.file}：不再导出 ${spec} 里的东西，用到的地方直接从定义它的文件导入`);
      }
    }
  }
  return list;
}

function checkWrites(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 6. 写数据库的代码放哪儿：queries.ts 和 queries/ 只读；要写的放 mutations.ts（校验也在那儿）。
  // 查的是写法上认得出来的调用（db.insert、tx.update 这些），接收的一方换个别的小名就查不到了，所以别换。
  for (const info of files.values()) {
    if (isTest(info.file) || !info.unit.startsWith("lib") || !info.writes || canWrite(info.file)) continue;
    const only = path.basename(info.file) === "queries.ts" || info.file.includes("/queries/");
    fail(
      "写入位置",
      only
        ? `${info.file}：这里只读不写，写数据库的函数放到 mutations.ts 里，校验也放那儿`
        : `${info.file}：写数据库的函数放 mutations.ts（保存藏品的最后一步在 save/write.ts，往公共目录里导资料的在 catalog/ 里）`,
    );
  }
  return list;
}

function checkLoads(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 7. 脚本要用 node 直接加载的那部分（领域、表结构、脚本共用的小工具），真的用 node 加载得起来
  // 导入写法那条查的是写法；这里查的是结果：类型当成了值导入、用了 node 剥掉类型时不支持的写法，
  // 编译器和打包工具都放得过，只有真加载一次才发现。
  // 只加载库，不加载 scripts/ 下的命令本身：那些一运行就去干活（读写数据库、访问外网），这里不能碰。
  const loadable = [...files.values()].filter(
    (info) =>
      !isTest(info.file) &&
      (info.unit === "scripts/lib" || info.unit === "db" || info.unit === "lib" || info.unit.startsWith("lib/")) &&
      !info.serverOnly &&
      !info.useServer &&
      !info.client &&
      ![...info.packages].some((name) => name === "server-only" || name === "next" || name.startsWith("next/")),
  );
  // 一个 node 进程里挨个加载：共用的依赖只加载一次，比一个文件开一个进程快得多
  const entries = loadable.map((info) => [info.file, new URL(`file://${path.join(root, info.file)}`).href]);
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", LOADER], {
    input: JSON.stringify(entries),
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  const lines = (run.stdout ?? "").split("\n").filter((line) => line.includes("\t"));
  if (run.status !== 0 && lines.length === 0) {
    fail("加载", `加载不了：${(run.stderr || run.stdout || String(run.error)).trim().split("\n").pop()}`);
  }
  // 失败的只报第一行：后面是 node 的堆栈，用不上
  for (const line of lines) {
    const [file, message] = line.split("\t");
    fail("加载", `${file}：node 加载不了，脚本用它就会出错：${message}`);
  }
  return list;
}

function checkPresets(files: Map<string, FileInfo>): Problem[] {
  const { list, fail } = collector();
  // 8. 预制的模板不是另一种东西：应用代码里不写死它们的编号。
  // 查的是写法上认得出来的：引号里的 book、music、game（注释里写着的不算）。
  for (const { file } of files.values()) {
    if (isTest(file) || !file.startsWith("src/") || mayNamePresets(file)) continue;
    // 先去掉注释（行号不变）：说的是“编号是 book”这种话不算写死
    const text = readFileSync(path.join(root, file), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      (block) => block.replace(/[^\n]/g, " "),
    );
    text.split("\n").forEach((raw, index) => {
      const found = PRESET_ID.exec(raw.replace(/\/\/.*$/, ""));
      if (found) {
        fail(
          "预制模板",
          `${file}:${index + 1}：不写死模板的编号 ${found[0]}。预制的模板只是定义写在 src/lib/templates/built-in.ts 里、不能删的普通模板，` +
            "和它有关的差别读定义里的数据（TemplateDef），自己建的类别和它走同一套",
        );
      }
    });
  }
  return list;
}
// ---------- 输出 ----------

const files = sourceFiles(isSkipped);
const problems = [
  ...checkImports(files),
  ...checkDependencies(files),
  ...checkBrowserBoundary(files),
  ...checkLengths(files),
  ...checkReexports(files),
  ...checkWrites(files),
  ...checkLoads(files),
  ...checkPresets(files),
];
if (process.argv.includes("--graph")) {
  const graph = new Map<string, Set<string>>();
  for (const info of files.values()) {
    if (isTest(info.file)) continue;
    const deps = graph.get(info.unit) ?? new Set<string>();
    for (const target of info.imports.keys()) {
      const to = files.get(target);
      if (to && !isTest(to.file) && to.unit !== info.unit) deps.add(to.unit);
    }
    graph.set(info.unit, deps);
  }
  for (const [unit, deps] of [...graph].sort()) {
    console.log(`${unit.padEnd(24)} → ${[...deps].sort().join(", ")}`);
  }
  console.log();
}

const rules = [...new Set(problems.map((problem) => problem.rule))];
if (rules.length > 0) {
  for (const rule of rules) {
    const mine = problems.filter((problem) => problem.rule === rule);
    console.log(`\n【${rule}】${mine.length} 处`);
    for (const { message } of mine) console.log(`  ${message}`);
  }
  console.log(`\n架构检查没有通过：${problems.length} 处不合格（规则见 scripts/check-architecture.mts 和 AGENTS.md）。`);
  process.exitCode = 1;
} else {
  console.log("架构检查通过。");
}
