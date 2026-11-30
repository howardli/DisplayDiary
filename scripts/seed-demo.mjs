// 往一个正在运行的应用里放一批示例藏品，用来看展示效果。
// 走的是真实的录入界面，所以图片会经过正常的上传和处理。
//
// 用法：npm run seed:demo -- http://localhost:3000 "登录密码" [--areas]
//
// 图片是代码生成的渐变色块，长宽比各不相同，用来看排版够用了。
// 加上 --areas 会顺便建几个展示区，按类别把示例藏品分进去，用来看分区陈列的效果。
// 注意：它会往你指定的那个应用的数据里加十几条示例藏品，想清楚了再跑。
import { chromium } from "@playwright/test";
import {
  BUILT_IN,
  FORMAT_KEY,
  FORMAT_LABELS,
  FREE_TEMPLATE,
  layerFields,
} from "../src/lib/templates/registry.ts";
import { gradientPng } from "./lib/demo-images.mjs";

const args = process.argv.slice(2);
const withAreas = args.includes("--areas");
const [base, password] = args.filter((arg) => arg !== "--areas");
if (!base || !password) {
  console.error('用法：npm run seed:demo -- http://localhost:3000 "登录密码" [--areas]');
  process.exit(2);
}

// --areas 时建的展示区。category 是顺便放进去的类别，不放的类别留在未归类。
// 选了类别的按类别放进对应的区，其余的都是自由添加（other）。
const DEMO_AREAS = [
  { name: "唱片墙", category: "music" },
  { name: "游戏架", category: "game" },
  { name: "书架", category: "book" },
  { name: "杂物架", category: "other" },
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

const DEMO_ITEMS = [
  {
    category: "game",
    format: "physical",
    title: "塞尔达传说 王国之泪",
    work: { developer: "Nintendo", publisher: "Nintendo", firstReleaseYear: "2023" },
    edition: { platform: ["switch"], editionName: "标准版", region: "hk-zh" },
    item: { condition: "sealed", codesUnused: true, contents: "说明书、地图" },
    common: { acquiredAt: "2023-05-12", price: "429", location: "书房 · 第二层" },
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
    work: { developer: "CD PROJEKT RED", publisher: "CD PROJEKT RED", firstReleaseYear: "2020" },
    edition: { platform: ["steam"], editionName: "终极版", storeId: "1091500" },
    item: { store: "steam" },
    common: { price: "199", acquiredAt: "2024-06-01" },
    images: [image(600, 900, "amber")],
  },
  {
    category: "music",
    format: "physical",
    title: "Random Access Memories",
    work: { artist: "Daft Punk" },
    edition: { mediaFormat: "lp", label: "Columbia", region: "us" },
    item: { discCondition: "nm", sleeveCondition: "nm" },
    common: { acquiredAt: "2024-03-02", price: "520", location: "客厅 · 黑胶架" },
    images: [image(1000, 1000, "slate"), image(1200, 900, "indigo")],
  },
  {
    category: "music",
    format: "physical",
    title: "范特西",
    work: { artist: "周杰伦" },
    edition: { mediaFormat: "cd", region: "tw" },
    item: { discCondition: "vgplus" },
    common: { price: "180" },
    images: [image(1000, 1000, "indigo")],
  },
  {
    category: "book",
    format: "physical",
    title: "三体",
    work: { author: "刘慈欣" },
    edition: { publisher: "重庆出版社", language: "zh-hans", publishYear: "2008", binding: "paperback" },
    item: { condition: "very_good" },
    common: { acquiredAt: "2019-10-05", price: "93", location: "书房 · 第三层" },
    images: [image(600, 900, "rose")],
  },
  {
    category: "book",
    format: "physical",
    title: "The Design of Everyday Things",
    work: { author: "Don Norman", originalLanguage: "英文" },
    edition: { publisher: "Basic Books", language: "en", binding: "hardcover" },
    item: { condition: "like_new", signed: "yes" },
    common: { price: "145" },
    images: [image(620, 930, "teal")],
  },
  // 下面这些自由添加：不选类别，信息都写在“自己补充的信息”里
  {
    category: "other",
    title: "某角色 1/7 手办",
    custom: [
      { name: "角色", value: "某角色" },
      { name: "出处作品", value: "某部动画" },
      { name: "比例", value: "1/7" },
      { name: "材质", value: "PVC、ABS" },
      { name: "盒况", value: "轻微压痕" },
    ],
    common: { acquiredAt: "2025-01-18", price: "1280", location: "展示柜 · 上层" },
    images: [image(900, 1200, "plum"), image(1200, 900, "plum"), image(900, 1200, "rose")],
  },
  {
    category: "other",
    title: "中世纪城堡积木",
    custom: [
      { name: "系列", value: "Icons" },
      { name: "产品编号", value: "10305" },
      { name: "发售年份", value: "2022" },
    ],
    common: { price: "3299" },
    images: [image(1200, 900, "moss")],
  },
  {
    category: "other",
    title: "乾隆通宝",
    custom: [
      { name: "朝代", value: "清" },
      { name: "面额", value: "当一文" },
      { name: "铸局", value: "宝泉局" },
      { name: "直径", value: "24.1 mm" },
      { name: "重量", value: "4.2 g" },
    ],
    common: { acquiredAt: "2023-11-11", price: "35", location: "钱币册 · 第 3 页" },
    images: [image(1000, 1000, "slate", { disc: "#b08d57", hole: "#3f3f46" })],
  },
  {
    category: "other",
    title: "马拉松完赛纪念章",
    custom: [
      { name: "授予机构", value: "某赛事组委会" },
      { name: "年代", value: "2024" },
      { name: "材质", value: "珐琅" },
      { name: "绶带", value: "蓝色绶带" },
    ],
    common: { acquiredAt: "2024-10-20" },
    images: [image(900, 1200, "teal", { disc: "#e0b34a" })],
  },
  {
    category: "other",
    title: "手作木勺",
    custom: [
      { name: "制作日期", value: "2025-03-15" },
      { name: "材料", value: "樟木" },
      { name: "表面处理", value: "胡桃油" },
      { name: "长度", value: "18 厘米" },
    ],
    common: { notes: "第一把自己做完的勺子，铲削的地方还不太平。" },
    images: [image(1200, 900, "amber"), image(900, 1200, "amber")],
  },
  // 故意不放图片，用来看没有封面时的样子
  {
    category: "book",
    format: "physical",
    title: "沙丘",
    work: { author: "Frank Herbert" },
    edition: { publisher: "读客文化", language: "zh-hans", binding: "paperback" },
    item: { condition: "good" },
    common: { acquiredAt: "2018-07-01", price: "59" },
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

async function fillLayer(page, category, layer, values, format) {
  for (const [key, raw] of Object.entries(values)) {
    // 形态是在表单最上面单选的，不在字段里填
    if (key === FORMAT_KEY) continue;
    const field = layerFields(category, layer, format).find((candidate) => candidate.key === key);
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

// 选填的东西都收在“更多信息”里。新打开的表单它是收着的，填之前先点开。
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

async function addItem(page, item) {
  const free = item.category === "other";
  // 自由添加没有模板，按 FREE_TEMPLATE 走，这样下面读字段的代码只有一套
  const category = free ? FREE_TEMPLATE : BUILT_IN[item.category];
  await page.goto(`${base}/items/new`);
  await settle(page);

  // 自由添加是默认的，不用选
  if (!free) await page.getByRole("radio", { name: category.label }).click();
  if (item.format) {
    await page.getByRole("radio", { name: FORMAT_LABELS[item.format] }).click();
  }
  await page.getByLabel(category.hasEdition ? "标题" : "名称", { exact: true }).fill(item.title);
  // 点一下标题栏，让联想列表收起来，免得挡住下面的控件
  await page.getByRole("heading", { name: "录入藏品" }).click();
  // 下面要填的几乎都是选填的，收在“更多信息”里
  await openDetails(page);

  if (category.hasEdition) {
    await fillLayer(page, category, "work", item.work ?? {});
    await fillLayer(page, category, "edition", item.edition ?? {});
    await fillLayer(page, category, "item", item.item ?? {}, item.format);
  }

  for (const [index, row] of (item.custom ?? []).entries()) {
    await page.getByRole("button", { name: "添加一条" }).click();
    await page.getByLabel(`第 ${index + 1} 条的名称`).fill(row.name);
    await page.getByLabel(`第 ${index + 1} 条的内容`).fill(row.value);
  }

  const common = item.common ?? {};
  for (const [label, key] of [
    ["入手日期", "acquiredAt"],
    ["价格", "price"],
    ["存放位置", "location"],
    ["来源", "source"],
    ["备注", "notes"],
  ]) {
    if (!common[key]) continue;
    if (key === "acquiredAt") await pickDate(page, common[key]);
    else await page.getByLabel(label, { exact: true }).fill(common[key]);
  }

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

// 通过首页上的“新建展示区”建一个区，顺便把未归类里某个类别的藏品放进去。
async function createArea(page, { name, category }) {
  await page.goto(`${base}/`);
  await settle(page);
  if ((await page.getByRole("region", { name, exact: true }).count()) > 0) {
    console.log(`已经有了，跳过：展示区“${name}”`);
    return;
  }
  await page.getByRole("button", { name: "新建展示区" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByLabel("顺便放进一些藏品").selectOption(category);
  await dialog.getByRole("button", { name: "新建" }).click();
  await dialog.waitFor({ state: "hidden" });
  console.log(`已建展示区：${name}`);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(30_000);

  await page.goto(`${base}/login`);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await page.getByRole("button", { name: "退出登录" }).waitFor();

  let added = 0;
  for (const [index, item] of DEMO_ITEMS.entries()) {
    const progress = `(${index + 1}/${DEMO_ITEMS.length})`;
    if (await alreadyAdded(page, item.title)) {
      console.log(`${progress} 已经有了，跳过：${item.title}`);
      continue;
    }
    await addItem(page, item);
    added += 1;
    console.log(`${progress} 已录入：${item.title}`);
  }
  console.log(`完成，新录入 ${added} 件示例藏品。`);

  if (withAreas) {
    for (const area of DEMO_AREAS) await createArea(page, area);
  }
} finally {
  await browser.close();
}
