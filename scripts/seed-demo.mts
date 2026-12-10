// 往一个正在运行的应用里放一批示例藏品，用来看展示效果。
// 走的是真实的录入界面，所以图片会经过正常的上传和处理。
//
// 用法：npm run seed:demo -- http://localhost:3000 "登录邮箱" "登录密码"
//
// 图片是代码生成的渐变色块，长宽比各不相同，用来看排版够用了。
// 录入只能在盒子里进行，所以先按类别建四个盒子（唱片、游戏、书、杂物），再把示例藏品录进各自的盒子。
// 书、唱片、游戏先在公共目录里找（和录入表单一样，先从目录里找，找不到再自己填）：
// 找得到就从目录里选，资料和封面都是目录里的，所以先照 README 把目录导进来（catalog:games、catalog:books、catalog:music）；
// 找不到的那几件点联想底下的“新建”自己填，填的是下面每件的 work、edition 里写的那些。
// 注意：它会往你指定的那个账号的数据里加十几条示例藏品，想清楚了再跑。
import { chromium, type Page } from "@playwright/test";
import { gradientPng } from "./lib/demo-images.mts";
import { BUILT_IN, type BuiltInTemplateId } from "../src/lib/templates/built-in.ts";
import {
  FORMAT_LABELS,
  type FieldDef,
  type Format,
  type Layer,
  type TemplateDef,
} from "../src/lib/templates/definition.ts";
import { layerFields } from "../src/lib/templates/values.ts";

const args = process.argv.slice(2);
const [base, email, password] = args;
if (!base || !email || !password) {
  console.error('用法：npm run seed:demo -- http://localhost:3000 "登录邮箱" "登录密码"');
  process.exit(2);
}

// 示例藏品按类别装在这四个盒子里。选了类别的进对应的盒子，其余的都是自由添加（other），进“杂物”
type DemoCategory = BuiltInTemplateId | "other";

const DEMO_BOXES: { name: string; category: DemoCategory }[] = [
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

type Palette = keyof typeof PALETTES;

// 一张示例照片：文件名、类型和图片内容，交给表单上的文件输入框
interface DemoImage {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const image = (
  width: number,
  height: number,
  palette: Palette,
  options: { disc?: string; hole?: string } = {},
): DemoImage => ({
  name: `cover-${width}x${height}.png`,
  mimeType: "image/png",
  buffer: gradientPng(width, height, PALETTES[palette], options),
});

// 模板某一层里各个字段的取值：多选的字段给几个值，其余的给一个
type FieldValues = Record<string, string | string[]>;

// 一件示例藏品，按录入表单上的样子写：类别、标题、你手里这一份的事（入手日期、备注）、照片。
// 书、唱片、游戏的标题先在公共目录里找，找得到就从目录里选，基本信息和版本都是目录里带出来的；
// 找不到就自己填，填的是 work、edition 里写的（键是字段的 key）
interface DemoItem {
  category: DemoCategory;
  // 标题用的是 LaunchBox 和豆瓣上的写法，才找得到目录里的那一个
  title: string;
  // 这样子东西在目录里有好几个版本时挑哪一个，写卡片上的那个词（比如 Switch）；不写就挑排在最前的
  version?: string;
  // 目录里的版本没带形态时（电脑上的游戏就是这样）替它选的形态。版本自己带着形态时选不了，这一项不起作用
  format?: Format;
  work?: FieldValues;
  edition?: FieldValues;
  common?: { acquiredAt?: string; notes?: string };
  images: DemoImage[];
}

const DEMO_ITEMS: DemoItem[] = [
  {
    category: "game",
    title: "The Legend of Zelda: Tears of the Kingdom",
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
    title: "Cyberpunk 2077",
    work: { developer: "CD PROJEKT RED", firstReleaseYear: "2020" },
    edition: { platform: ["steam"], editionName: "终极版" },
    // 电脑上的版本：数字版，上传的图是版本的封面
    version: "PC",
    format: "digital",
    common: { acquiredAt: "2024-06-01", notes: "Steam 上买的，199 元" },
    images: [image(600, 900, "amber")],
  },
  {
    category: "music",
    title: "Random Access Memories",
    work: { artist: "Daft Punk" },
    edition: { mediaFormat: "lp", label: "Columbia", region: "us" },
    common: { acquiredAt: "2024-03-02", notes: "碟面和封套都近新，520 元\n客厅 · 黑胶架" },
    images: [image(1000, 1000, "slate"), image(1200, 900, "indigo")],
  },
  {
    category: "music",
    title: "范特西",
    work: { artist: "周杰伦" },
    edition: { mediaFormat: "cd", region: "tw" },
    common: { notes: "180 元" },
    images: [image(1000, 1000, "indigo")],
  },
  {
    category: "book",
    title: "三体",
    work: { author: "刘慈欣" },
    edition: { publisher: "重庆出版社", language: "zh-hans", publishDate: "2008", binding: "paperback" },
    common: { acquiredAt: "2019-10-05", notes: "93 元\n书房 · 第三层" },
    images: [image(600, 900, "rose")],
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
    title: "沙丘",
    work: { author: "Frank Herbert" },
    edition: { publisher: "读客文化", language: "zh-hans", binding: "paperback" },
    common: { acquiredAt: "2018-07-01", notes: "59 元" },
    images: [],
  },
];

// 等浏览器接管完页面。服务器先送来的那份内容会藏在一个容器里，接管之后才被移除。
const settle = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll("[id^='S:']").length === 0);

const labelOf = (field: FieldDef, value: string): string =>
  field.options?.find((option) => option.value === value)?.label ?? value;

// 多选字段是一个弹出来的列表，选项名可能和原生下拉框里的重名，所以限定到列表里。
async function pickOption(page: Page, field: FieldDef, value: string): Promise<void> {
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

// 自己填时按模板里的字段填某一层：多选的从列表里挑，下拉的选，日期从面板上选，其余的打字
async function fillLayer(
  page: Page,
  template: TemplateDef,
  layer: Layer,
  values: FieldValues,
): Promise<void> {
  for (const [key, raw] of Object.entries(values)) {
    const field = layerFields(template, layer).find((candidate) => candidate.key === key);
    if (!field) throw new Error(`${template.id} 的 ${layer} 层没有字段 ${key}`);
    const value = Array.isArray(raw) ? raw : [raw];
    if (field.kind === "multiselect") {
      for (const item of value) await pickOption(page, field, item);
    } else if (field.kind === "select" || field.kind === "boolean") {
      await page.getByLabel(field.label, { exact: true }).selectOption(String(value[0]));
    } else if (field.kind === "date") {
      await pickDate(page, field.label, String(value[0]));
    } else {
      await page.getByLabel(field.label, { exact: true }).fill(String(value[0]));
    }
  }
}

// 模板里的字段都是选填的，收在“更多信息”里。新打开的表单它是收着的，填之前先点开。
async function openDetails(page: Page): Promise<void> {
  const entry = page.getByText("更多信息", { exact: true });
  const open = await entry.locator("xpath=ancestor::details[1]").getAttribute("open");
  if (open === null) await entry.click();
}

// 日期只能从面板上选，不能打字：value 写到哪一层，就是年、年月还是年月日。只选到年、年月的，选完把面板收起来。
// 和端到端测试里的 pickDate（e2e/helpers.ts）是同一个走法。
async function pickDate(page: Page, label: string, value: string): Promise<void> {
  const [year, month, day] = value.split("-");
  await page.getByLabel(label, { exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择日期" }).filter({ visible: true });
  // 已经选到年月的，一打开停在月份或者日子那一层：先点面包屑回到年份
  const crumb = picker.getByRole("button", { name: /^\d{4}年$/ });
  if ((await crumb.count()) > 0) await crumb.first().click();
  // 年份一页二十年，要的不在这一页就往早的翻
  const wanted = picker.getByRole("button", { name: year, exact: true });
  for (let turn = 0; (await wanted.count()) === 0 && turn < 20; turn += 1) {
    await picker.getByRole("button", { name: "更早的年份" }).click();
  }
  await wanted.click();
  if (month) await picker.getByRole("button", { name: `${Number(month)}月`, exact: true }).click();
  // 选了日子面板自己收起；只到年、年月的，按 Esc 收起
  if (day) await picker.getByRole("button", { name: String(Number(day)), exact: true }).click();
  else await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 书、唱片、游戏先从目录里选：在联想里找标题一模一样的那一行，点它。
 * 这样子东西有好几个版本时先挑是哪一个：按 version 写的挑，没写就挑排在最前的。
 * 目录里没有这样东西时返回 false。
 */
async function pickFromCatalog(page: Page, item: DemoItem): Promise<boolean> {
  await page.getByLabel("标题", { exact: true }).fill(item.title);
  const list = page.getByRole("listbox", { name: "已经录过的" });
  const row = list
    .getByRole("option", { name: new RegExp(`^${escapeRegExp(item.title)}\\s`) })
    .first();
  // 联想要等一小会儿才出来；等不到就是目录里没有
  const found = await row.waitFor({ state: "visible", timeout: 8000 }).then(
    () => true,
    () => false,
  );
  if (!found) return false;
  await row.click();

  // 有好几个版本的要挑。挑版本的那一片是点了之后才出来的，等它出来再认；
  // 只有一个版本的没有这一片，作品卡底下直接是版本那一行（见 src/components/item-form/work-block.tsx 的 VersionLine）
  const chooser = page.getByRole("group", { name: "版本" });
  await page
    .locator('[role="group"][aria-label="版本"], [data-slot="version-line"]')
    .first()
    .waitFor();
  if (await chooser.isVisible()) {
    // 卡片也是现查的：不写 version、或者写的那个不在时，挑排在最前的一张
    const tile = item.version
      ? chooser.getByRole("button", { name: item.version, exact: true }).or(chooser.getByRole("button").first())
      : chooser.getByRole("button").first();
    await tile.first().click();
  }
  return true;
}

/**
 * 目录里没有这样东西：点联想底下的“新建《标题》”，模板里的字段就都出来了（标题已经填好了），交回 true。
 * 列表里没有这一行时交回 false。
 */
async function startHandFilling(page: Page, item: DemoItem): Promise<boolean> {
  const row = page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option", { name: new RegExp(`^新建《${escapeRegExp(item.title)}》`) });
  if (!(await row.isVisible())) return false;
  await row.click();
  return true;
}

/** 录一件示例藏品。书、唱片、游戏在目录里找不到、又没法自己填时什么都不录，返回 false。 */
async function addItem(page: Page, item: DemoItem, boxId: string): Promise<boolean> {
  const free = item.category === "other";
  // 书、唱片、游戏是不是自己填的（目录里没有）
  let handFilled = false;
  // 录入只能在盒子里进行：表单的网址上带着盒子，新藏品放进它
  await page.goto(`${base}/items/new?box=${boxId}`);
  await settle(page);

  if (free) {
    // 自由添加是默认的，不用选；它没有模板（按 FREE_TEMPLATE 走），名字那一栏叫“名称”
    await page.getByLabel("名称", { exact: true }).fill(item.title);
    // 点一下标题栏，让输入框失焦
    await page.getByRole("heading", { name: "录入藏品" }).click();
  } else {
    // 自由添加是默认的，先换成那个类别
    await page.getByRole("radio", { name: item.category === "game" ? "游戏" : item.category === "music" ? "唱片" : "书籍" }).click();
    // 目录里有就从目录里选，资料和封面都是目录里的；没有就自己填
    if (!(await pickFromCatalog(page, item))) {
      if (!(await startHandFilling(page, item))) return false;
      handFilled = true;
    }
  }

  // 模板里的字段都是选填的，收在“更多信息”里。新打开的表单它是收着的，填之前先点开
  await openDetails(page);
  // 目录里的版本没带形态时替它选一个；带着形态时那一排只能看，选不了，就不用管
  if (item.format) {
    const shape = page.getByRole("radio", { name: FORMAT_LABELS[item.format] });
    if (await shape.isEnabled()) await shape.click();
  }
  // 自己填的：按模板里的字段填作品和版本两层。数字版的先改了形态再填版本
  if (handFilled) {
    const template = BUILT_IN[item.category as BuiltInTemplateId];
    await fillLayer(page, template, "work", item.work ?? {});
    await fillLayer(page, template, "edition", item.edition ?? {});
  }

  const common = item.common ?? {};
  if (common.acquiredAt) await pickDate(page, "入手日期", common.acquiredAt);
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
  return true;
}

// 这个标题的藏品是不是已经录过了。重复运行这个脚本时，录过的会跳过。
async function alreadyAdded(page: Page, title: string): Promise<boolean> {
  await page.goto(`${base}/?q=${encodeURIComponent(title)}`);
  await settle(page);
  return (await page.getByRole("link", { name: title, exact: true }).count()) > 0;
}

// 首页上每个盒子是一格链接，读出来的名字是“盒子名，几件”，地址是 /boxes/编号。返回编号，没有这个盒子时返回 null
async function boxId(page: Page, name: string): Promise<string | null> {
  const link = page.getByRole("link", { name: new RegExp(`^${escapeRegExp(name)}，`) });
  if ((await link.count()) === 0) return null;
  const href = await link.getAttribute("href");
  return href?.split("/").pop() ?? null;
}

// 通过首页上的“新建盒子”建一个盒子，返回它的编号。已经有了（重复运行时）就用那个。
async function ensureBox(page: Page, name: string): Promise<string> {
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
  const created = await boxId(page, name);
  // 刚才等到它出现在首页上了，一定找得到
  if (!created) throw new Error(`盒子“${name}”建好了，但首页上找不到它`);
  return created;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(30_000);

  await page.goto(`${base}/login`);
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await page.getByRole("button", { name: "退出登录" }).waitFor();

  // 先有盒子才能录入
  const boxes = new Map<string, string>();
  for (const box of DEMO_BOXES) boxes.set(box.category, await ensureBox(page, box.name));

  let added = 0;
  for (const [index, item] of DEMO_ITEMS.entries()) {
    const progress = `(${index + 1}/${DEMO_ITEMS.length})`;
    if (await alreadyAdded(page, item.title)) {
      console.log(`${progress} 已经有了，跳过：${item.title}`);
      continue;
    }
    const boxId = boxes.get(item.category);
    // DEMO_BOXES 给每个类别都建了盒子，一定查得到
    if (!boxId) throw new Error(`没有给“${item.category}”建盒子`);
    if (!(await addItem(page, item, boxId))) {
      console.log(`${progress} 没录上：${item.title}`);
      continue;
    }
    added += 1;
    console.log(`${progress} 已录入：${item.title}`);
  }
  console.log(`完成，新录入 ${added} 件示例藏品。`);
} finally {
  await browser.close();
}
