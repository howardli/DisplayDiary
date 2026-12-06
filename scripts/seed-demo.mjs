// 往一个正在运行的应用里放一批示例藏品，用来看展示效果。
// 走的是真实的录入界面，所以图片会经过正常的上传和处理。
//
// 用法：npm run seed:demo -- http://localhost:3000 "登录密码"
//
// 图片是代码生成的渐变色块，长宽比各不相同，用来看排版够用了。
// 录入只能在盒子里进行，所以先按类别建四个盒子（唱片、游戏、书、杂物），再把示例藏品录进各自的盒子。
// 注意：它会往你指定的那个应用的数据里加十几条示例藏品，想清楚了再跑。
import { chromium } from "@playwright/test";
import {
  BUILT_IN,
  FORMAT_LABELS,
  FREE_TEMPLATE,
  layerFields,
} from "../src/lib/templates/registry.ts";
import { gradientPng } from "./lib/demo-images.mjs";

const args = process.argv.slice(2);
const [base, password] = args;
if (!base || !password) {
  console.error('用法：npm run seed:demo -- http://localhost:3000 "登录密码"');
  process.exit(2);
}

// 示例藏品按类别装在这四个盒子里。选了类别的进对应的盒子，其余的都是自由添加（other），进“杂物”
const DEMO_BOXES = [
  { name: "唱片", category: "music" },
  { name: "游戏", category: "game" },
  { name: "书", category: "book" },
  { name: "杂物", category: "other" },
];

// 每张图的 [宽, 高, 渐变色, 选项]
const PALETTES = {
  teal: ["#0f766e", "#134e4a"],
  indigo: ["#4338ca", "#1e1b4b"],
  amber: ["#d97706", "#78350f"],
  plum: ["#a21caf", "#4a044e"],
  moss: ["#4d7c0f", "#1a2e05"],
  slate: ["#475569", "#0f172a"],
  rose: ["#be123c", "#4c0519"],
};

const image = (width, height, palette, options) => ({
  name: `cover-${width}x${height}.png`,
  mimeType: "image/png",
  buffer: gradientPng(width, height, PALETTES[palette], options),
});

// 选了书籍、唱片、游戏这些类别，必须写的只有标题；模板里的字段（作者、平台、媒体格式，连同出版社、地区、
// 版本名）都是选填的，想填再填，从目录里选中作品和版本时它们带着值出现。价格、新旧、放在哪儿写在备注里。
// 示例里字段和备注都填了，用来看卡片上的小标签和详情页上的表。
const DEMO_ITEMS = [
  {
    category: "game",
    format: "physical",
    title: "塞尔达传说 王国之泪",
    work: { developer: "Nintendo", firstReleaseYear: "2023" },
    edition: { platform: ["switch"], editionName: "标准版", region: "hk-zh" },
    // 你手里这一份的事（价格、新旧、放在哪儿）随手写在备注里
    common: { acquiredAt: "2023-05-12", notes: "全新未拆，兑换码没用过，429 元\n书房 · 第二层" },
    images: [
      image(600, 1000, "moss"),
      image(1200, 900, "teal"),
      image(900, 1200, "slate"),
    ],
  },
  {
    category: "game",
    format: "digital",
    title: "赛博朋克 2077",
    work: { developer: "CD PROJEKT RED", firstReleaseYear: "2020" },
    edition: { platform: ["steam"], editionName: "终极版" },
    common: { acquiredAt: "2024-06-01", notes: "Steam 上买的，199 元" },
    images: [image(600, 900, "amber")],
  },
  {
    category: "music",
    format: "physical",
    title: "Random Access Memories",
    work: { artist: "Daft Punk" },
    edition: { mediaFormat: "lp", label: "Columbia", region: "us" },
    common: { acquiredAt: "2024-03-02", notes: "碟面和封套都近新，520 元\n客厅 · 黑胶架" },
    images: [image(1000, 1000, "slate"), image(1200, 900, "indigo")],
  },
  {
    category: "music",
    format: "physical",
    title: "范特西",
    work: { artist: "周杰伦" },
    edition: { mediaFormat: "cd", region: "tw" },
    common: { notes: "180 元" },
    images: [image(1000, 1000, "indigo")],
  },
  {
    category: "book",
    format: "physical",
    title: "三体",
    work: { author: "刘慈欣" },
    edition: { publisher: "重庆出版社", language: "zh-hans", publishDate: "2008", binding: "paperback" },
    common: { acquiredAt: "2019-10-05", notes: "93 元\n书房 · 第三层" },
    images: [image(600, 900, "rose")],
  },
  {
    category: "book",
    format: "physical",
    title: "The Design of Everyday Things",
    work: { author: "Don Norman", originalLanguage: "英文" },
    edition: { publisher: "Basic Books", language: "en", binding: "hardcover" },
    common: { notes: "近全新，有作者的签名，145 元" },
    images: [image(620, 930, "teal")],
  },
  // 下面这些自由添加：不选类别，想记的都写在备注里
  {
    category: "other",
    title: "某角色 1/7 手办",
    common: {
      acquiredAt: "2025-01-18",
      notes:
        "某部动画的某角色，1/7，PVC、ABS\n盒况：轻微压痕\n1280 元，展示柜 · 上层",
    },
    images: [
      image(900, 1200, "plum"),
      image(1200, 900, "plum"),
      image(900, 1200, "rose"),
    ],
  },
  {
    category: "other",
    title: "中世纪城堡积木",
    common: { notes: "Icons 10305，2022 年发售\n3299 元" },
    images: [image(1200, 900, "moss")],
  },
  {
    category: "other",
    title: "乾隆通宝",
    common: {
      acquiredAt: "2023-11-11",
      notes:
        "清，宝泉局铸，当一文\n直径 24.1 mm，重 4.2 g\n35 元，钱币册 · 第 3 页",
    },
    images: [image(1000, 1000, "slate", { disc: "#b08d57", hole: "#3f3f46" })],
  },
  {
    category: "other",
    title: "马拉松完赛纪念章",
    common: {
      acquiredAt: "2024-10-20",
      notes: "某赛事组委会 2024 年授予\n珐琅，蓝色绶带",
    },
    images: [image(900, 1200, "teal", { disc: "#e0b34a" })],
  },
  {
    category: "other",
    title: "手作木勺",
    common: {
      notes:
        "2025-03-15 做的，樟木，胡桃油，18 厘米\n第一把自己做完的勺子，铲削的地方还不太平。",
    },
    images: [image(1200, 900, "amber"), image(900, 1200, "amber")],
  },
  // 故意不放图片，用来看没有封面时的样子
  {
    category: "book",
    format: "physical",
    title: "沙丘",
    work: { author: "Frank Herbert" },
    edition: { publisher: "读客文化", language: "zh-hans", binding: "paperback" },
    common: { acquiredAt: "2018-07-01", notes: "59 元" },
    images: [],
  },
];

// 等浏览器接管完页面。服务器先送来的那份内容会藏在一个容器里，接管之后才被移除。
const settle = (page) =>
  page.waitForFunction(() => document.querySelectorAll("[id^='S:']").length === 0);

const labelOf = (field, value) =>
  field.options?.find((option) => option.value === value)?.label ?? value;

// 多选字段是一个弹出来的列表，选项名可能和原生下拉框里的重名，所以限定到列表里。
async function pickOption(page, field, value) {
  await page.getByRole("button", { name: field.label, exact: true }).click();
  const label = labelOf(field, value);
  const item = page
    .locator("[data-slot=command-item]")
    .filter({ hasText: new RegExp(`^${label}$`) });
  if ((await item.count()) === 0) {
    // 不在候选项里，输入之后按回车添加
    await page.getByPlaceholder("搜索，或者输入新选项").fill(label);
    await page.keyboard.press("Enter");
  } else {
    await item.click();
  }
  await page.keyboard.press("Escape");
}

async function fillLayer(page, category, layer, values) {
  for (const [key, raw] of Object.entries(values)) {
    const field = layerFields(category, layer).find((candidate) => candidate.key === key);
    if (!field) throw new Error(`${category.id} 的 ${layer} 层没有字段 ${key}`);
    const value = Array.isArray(raw) ? raw : [raw];
    if (field.kind === "multiselect") {
      for (const item of value) await pickOption(page, field, item);
    } else if (field.kind === "select" || field.kind === "boolean") {
      await page.getByLabel(field.label, { exact: true }).selectOption(String(value[0]));
    } else {
      await page.getByLabel(field.label, { exact: true }).fill(String(value[0]));
    }
  }
}

// 模板里的字段都是选填的，收在“更多信息”里。新打开的表单它是收着的，填之前先点开。
async function openDetails(page) {
  const entry = page.getByText("更多信息", { exact: true });
  const open = await entry.locator("xpath=ancestor::details[1]").getAttribute("open");
  if (open === null) await entry.click();
}

// 日期只能从面板上选，不能打字：点到哪一层，就是年、年月还是年月日
async function pickDate(page, value) {
  const [year, month, day] = value.split("-");
  await page.getByLabel("入手日期", { exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择日期" });
  await picker.getByRole("button", { name: year, exact: true }).click();
  if (month) await picker.getByRole("button", { name: `${Number(month)}月`, exact: true }).click();
  if (day) await picker.getByRole("button", { name: String(Number(day)), exact: true }).click();
  else await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
}

async function addItem(page, item, boxId) {
  const free = item.category === "other";
  // 自由添加没有模板，按 FREE_TEMPLATE 走：它没有作品和版本，名字那一栏叫“名称”
  const category = free ? FREE_TEMPLATE : BUILT_IN[item.category];
  // 录入只能在盒子里进行：表单的网址上带着盒子，新藏品放进它
  await page.goto(`${base}/items/new?box=${boxId}`);
  await settle(page);

  // 自由添加是默认的，不用选
  if (!free) await page.getByRole("radio", { name: category.label }).click();
  await page.getByLabel(category.hasEdition ? "标题" : "名称", { exact: true }).fill(item.title);
  // 点一下标题栏，让联想列表收起来，免得挡住下面的控件
  await page.getByRole("heading", { name: "录入藏品" }).click();
  // 模板里的字段都是选填的，收在“更多信息”里；形态也在里面，默认是实体。数字版的先改形态，再填版本
  await openDetails(page);
  if (item.format === "digital") {
    await page.getByRole("radio", { name: FORMAT_LABELS.digital }).click();
  }
  if (category.hasEdition) {
    await fillLayer(page, category, "work", item.work ?? {});
    await fillLayer(page, category, "edition", item.edition ?? {});
  }

  const common = item.common ?? {};
  if (common.acquiredAt) await pickDate(page, common.acquiredAt);
  if (common.notes) await page.getByLabel("备注", { exact: true }).fill(common.notes);

  if (item.images.length > 0) {
    await page.locator("input[type=file]").setInputFiles(item.images);
    // 等每一张都传完，预览换成服务器上的缩略图
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll("form ul li img")];
      return images.length > 0 && images.every((img) => img.getAttribute("src")?.startsWith("/media/"));
    }, null, { timeout: 60_000 });
  }

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForURL(/\/items\/[0-9a-f-]{36}$/);
  await settle(page);
}

// 这个标题的藏品是不是已经录过了。重复运行这个脚本时，录过的会跳过。
async function alreadyAdded(page, title) {
  await page.goto(`${base}/?q=${encodeURIComponent(title)}`);
  await settle(page);
  return (await page.getByRole("link", { name: title, exact: true }).count()) > 0;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 首页上每个盒子是一格链接，读出来的名字是“盒子名，几件”，地址是 /boxes/编号。返回编号，没有这个盒子时返回 null
async function boxId(page, name) {
  const link = page.getByRole("link", { name: new RegExp(`^${escapeRegExp(name)}，`) });
  if ((await link.count()) === 0) return null;
  return (await link.getAttribute("href")).split("/").pop();
}

// 通过首页上的“新建盒子”建一个盒子，返回它的编号。已经有了（重复运行时）就用那个。
async function ensureBox(page, name) {
  await page.goto(`${base}/`);
  await settle(page);
  const existing = await boxId(page, name);
  if (existing) {
    console.log(`已经有了，跳过：盒子“${name}”`);
    return existing;
  }
  await page.getByRole("button", { name: "新建盒子" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建" }).click();
  await dialog.waitFor({ state: "hidden" });
  console.log(`已建盒子：${name}`);
  await page.getByRole("link", { name: new RegExp(`^${escapeRegExp(name)}，`) }).waitFor();
  return boxId(page, name);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(30_000);

  await page.goto(`${base}/login`);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await page.getByRole("button", { name: "退出登录" }).waitFor();

  // 先有盒子才能录入
  const boxes = new Map();
  for (const box of DEMO_BOXES) boxes.set(box.category, await ensureBox(page, box.name));

  let added = 0;
  for (const [index, item] of DEMO_ITEMS.entries()) {
    const progress = `(${index + 1}/${DEMO_ITEMS.length})`;
    if (await alreadyAdded(page, item.title)) {
      console.log(`${progress} 已经有了，跳过：${item.title}`);
      continue;
    }
    await addItem(page, item, boxes.get(item.category));
    added += 1;
    console.log(`${progress} 已录入：${item.title}`);
  }
  console.log(`完成，新录入 ${added} 件示例藏品。`);
} finally {
  await browser.close();
}
