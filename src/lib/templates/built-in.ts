// 自带的三个模板（书籍、唱片、游戏），连同自由添加用的模板、每个模板都有的四个字段、作品之间的关系类型。
// 都是不查数据库的常量，服务器、浏览器、脚本都能加载。
//
// 这三个只是预制的模板：和新建类别时自己建的是同一种东西（TemplateDef），字段、卡片的样子、怎么算“同一样东西”
// 都写在这里，别处的代码只读定义里的数据，不认“这是不是这三个里的一个”。只有一点和别的模板不同，
// 也写在定义里（closed）：公共目录的资料按它们的字段存着，所以基本信息和版本定死，各个空间只能往藏品上加字段。
// 这三个不归任何空间（数据库里 templates 表的 owner_space_id 是空的），所以不能删，定好的部分谁也不能改。
// 候选项在 options.ts，数据结构在 definition.ts。
import type { TemplateDef } from "./definition.ts";
import { ALBUM_TYPES, GAME_PLATFORMS, REGIONS } from "./options.ts";

// ---------- 自带的模板 ----------
// 顺序是书、唱片、游戏。编号就是数据库 templates 表里的编号，公共目录里的作品也按它归类。
//
// 自带的模板在藏品层一个字段都没有：你手里这一份的价格、新旧、放在哪儿，都写在备注里，不再一项一项地填。
// 想要能筛选、能排序的字段（比如成色），自己往藏品层上加（见 fields.ts）。
//
// 作品和版本层的字段（作者、平台、媒体格式，连同出版社、地区、版本名这些）自己录的时候没有一个是必填的：
// 必须写的只有名字，其余想填再填。从目录里或者录过的里面选中作品和版本时，这些字段带着值出现，只能看不能改；
// 两边用的是同一套字段，卡片、筛选、挑版本读的也都是它们。

export type BuiltInTemplateId = "book" | "music" | "game";

export const BUILT_IN_TEMPLATE_IDS = ["book", "music", "game"] as const;

// 三个都连着公共目录：目录里的资料按基本信息和版本的字段存着，这两层定死，各个空间只能往藏品上加字段
const IN_CATALOG = { closed: ["work", "edition"] as const };

export const BUILT_IN: Record<BuiltInTemplateId, TemplateDef> = {
  game: {
    id: "game",
    label: "游戏",
    hasFormat: true,
    hasEdition: true,
    suggestedTags: ["想玩", "在玩", "已通关"],
    preference: ["platform", "region"],
    ...IN_CATALOG,
    // 栏位用默认的 3:4：游戏盒有瘦有胖
    // 只认标题，不比开发商：目录里的游戏本来就是按标题归成一个作品的（见 src/lib/catalog/launchbox/editions.ts 的 groupByTitle）。
    // 标题里的罗马数字和阿拉伯数字算一样
    identity: { makers: [], traits: [], numerals: true },
    // 发行商是版本层的字段：同一个游戏在各个平台、各个地区是不同的发行商发的（见 launchbox/editions.ts 的 editionAttributes）。
    // 书的出版社、唱片的厂牌也是版本层的
    work: [
      { key: "series", label: "系列", kind: "text" },
      { key: "developer", label: "开发商", kind: "text" },
      { key: "firstReleaseYear", label: "首发年份", kind: "number" },
    ],
    edition: [
      {
        key: "platform",
        label: "平台",
        kind: "multiselect",
        filterable: true,
        options: GAME_PLATFORMS,
        allowCustom: true,
        placeholder: "可以选多个",
      },
      {
        key: "editionName",
        label: "版本名",
        kind: "text",
        placeholder: "如 标准版、终极版、年度版",
      },
      {
        key: "region",
        label: "地区",
        kind: "select",
        options: REGIONS,
        allowCustom: true,
        filterable: true,
      },
      { key: "publisher", label: "发行商", kind: "text" },
      { key: "releaseDate", label: "发行日期", kind: "date" },
      { key: "barcode", label: "条码", kind: "text" },
      {
        key: "storeId",
        label: "商店标识",
        kind: "text",
        placeholder: "如 Steam AppID，以后用来自动补全封面和信息",
      },
    ],
    item: { physical: [], digital: [] },
    badges: ["platform"],
    subtitle: ["editionName", "region"],
    subtitleLayer: "edition",
    byline: ["developer"],
  },
  music: {
    id: "music",
    label: "唱片",
    hasFormat: true,
    hasEdition: true,
    suggestedTags: ["想听", "常听"],
    preference: ["mediaFormat"],
    ...IN_CATALOG,
    // 唱片是方的
    slot: 1,
    // 表演者是同一个人就是同一张。专辑类型两边都写了的要一样：自己录的常常不写，没写的不比
    identity: { makers: ["artist"], traits: ["albumType"], numerals: false },
    // 目录里的唱片，作品层的后三项和版本名都是从条目的资料里算出来的（见 src/lib/catalog/douban/music-release.ts 的 toMusicWork）
    work: [
      { key: "artist", label: "艺术家", kind: "text" },
      { key: "albumType", label: "专辑类型", kind: "select", filterable: true, options: ALBUM_TYPES },
      { key: "firstReleaseYear", label: "首发年份", kind: "number" },
      { key: "genre", label: "流派", kind: "text" },
    ],
    edition: [
      {
        key: "mediaFormat",
        label: "媒体格式",
        kind: "select",
        filterable: true,
        options: [
          { value: "cd", label: "CD" },
          { value: "sacd", label: "SACD" },
          { value: "lp", label: "LP" },
          { value: "single12", label: "12 寸单曲" },
          { value: "single7", label: "7 寸单曲" },
          { value: "cassette", label: "磁带" },
          { value: "digital", label: "数字专辑" },
        ],
      },
      {
        key: "editionName",
        label: "版本名",
        kind: "text",
        placeholder: "如 再版、日压、限量版",
      },
      { key: "label", label: "厂牌", kind: "text" },
      {
        key: "catalogNo",
        label: "目录编号",
        kind: "text",
        placeholder: "印在盘面或封套上的编号",
      },
      {
        key: "region",
        label: "地区",
        kind: "select",
        options: REGIONS,
        allowCustom: true,
        filterable: true,
      },
      {
        key: "pressing",
        label: "压盘版本",
        kind: "text",
        placeholder: "如 初压、180g 再压",
      },
      { key: "releaseDate", label: "发行日期", kind: "date" },
      { key: "barcode", label: "条码", kind: "text" },
    ],
    item: { physical: [], digital: [] },
    badges: ["mediaFormat"],
    // 版本名排第一：同一张专辑的几个版本靠它分得开。目录里的唱片带着发行日期和厂牌，自己录的多半只写地区和压盘版本
    subtitle: ["editionName", "releaseDate", "label", "region", "pressing"],
    subtitleLayer: "edition",
    byline: ["artist"],
  },
  book: {
    id: "book",
    label: "书籍",
    hasFormat: true,
    hasEdition: true,
    suggestedTags: ["想读", "在读", "已读"],
    ...IN_CATALOG,
    // 书多半是这个比例，比如 347x500 的封面
    slot: 0.7,
    // 书名一样的太多了，作者也是同一个人才算同一本。别的基本信息不比
    identity: { makers: ["author"], traits: [], numerals: false },
    work: [
      { key: "author", label: "作者", kind: "text" },
      { key: "originalLanguage", label: "原文语言", kind: "text" },
    ],
    edition: [
      {
        key: "publisher",
        label: "出版社",
        kind: "text",
      },
      { key: "translator", label: "译者", kind: "text" },
      {
        key: "language",
        label: "语言",
        kind: "select",
        options: [
          { value: "zh-hans", label: "简体中文" },
          { value: "zh-hant", label: "繁体中文" },
          { value: "en", label: "英文" },
          { value: "ja", label: "日文" },
        ],
        allowCustom: true,
      },
      // 可以只写到年或者年月，同入手日期（见 src/lib/core/partial-date.ts）。以前是只记年的数字“出版年份”
      { key: "publishDate", label: "出版日期", kind: "date" },
      {
        key: "printing",
        label: "版次",
        kind: "text",
        placeholder: "如 二版三印",
      },
      { key: "isbn", label: "ISBN", kind: "text" },
      {
        key: "binding",
        label: "装帧",
        kind: "select",
        options: [
          { value: "paperback", label: "平装" },
          { value: "hardcover", label: "精装" },
          { value: "special", label: "特装" },
          { value: "deckle", label: "毛边" },
          { value: "limited", label: "限量" },
        ],
        allowCustom: true,
        filterable: true,
      },
    ],
    item: { physical: [], digital: [] },
    badges: ["binding"],
    subtitle: ["publisher", "publishDate", "translator"],
    subtitleLayer: "edition",
    byline: ["author"],
  },
};

/** 自带的三个模板，顺序是书、唱片、游戏。 */
export const BUILT_IN_LIST: readonly TemplateDef[] = BUILT_IN_TEMPLATE_IDS.map(
  (id) => BUILT_IN[id],
);

/** 这个编号是不是自带的模板。 */
export const isBuiltInTemplate = (id: string | undefined | null): id is BuiltInTemplateId =>
  typeof id === "string" && Object.hasOwn(BUILT_IN, id);

/** 按编号找自带的模板。不是这三个就当作没有。 */
export function builtInTemplate(id: string | undefined | null): TemplateDef | undefined {
  return isBuiltInTemplate(id) ? BUILT_IN[id] : undefined;
}

/**
 * 没有选类别的藏品（自由添加）按它来记：只有藏品一层，上面一个自带的字段都没有，想记的都写在备注里。
 * 它不是数据库里的模板，只是让“没有模板”也能走同一套读取字段的代码。
 */
export const FREE_TEMPLATE: TemplateDef = {
  id: "",
  label: "其他",
  hasFormat: false,
  hasEdition: false,
  work: [],
  edition: [],
  item: [],
  badges: [],
  subtitle: [],
  subtitleLayer: "edition",
  suggestedTags: [],
};

// ---------- 每个模板都有的四个字段 ----------

/**
 * 每个模板都有、不能删改的四个字段，自己建的模板也一样。
 * 它们不在各层的字段清单里，而是藏品自己的列：名称是 items.title，两个日期是 acquired_at 和 lost_at，
 * 备注是 notes，所以不受“自带的模板只能往藏品上加字段”这些规矩管，也不会被删掉。
 * 模板弹窗里给人看的清单从这里读。
 */
export const DEFAULT_FIELDS = [
  {
    key: "title",
    label: "名称",
    required: true,
    // 选了类别的标品，名称就是作品的名字，表单上写的是“标题”
    hint: "这件东西叫什么",
  },
  { key: "acquiredAt", label: "入手日期", required: false, hint: "它到你手里的那一天" },
  {
    key: "lostAt",
    label: "失去日期",
    required: false,
    // 录的时候东西刚到手，谈不上失去，所以录入的表单里不出它，编辑的时候才有
    hint: "不再拥有它的那一天：卖了、送人了、丢了、坏了都算。录入的时候不出，编辑的时候才补",
  },
  {
    key: "notes",
    label: "备注",
    required: false,
    hint: "你手里这一份的事，想记什么就写什么：多少钱买的、新旧、放在哪儿、有什么特别的地方",
  },
] as const;

/** 某个默认字段的名字。表单和详情页上的标签从这里取，和模板弹窗里写的保持一致。 */
export const defaultFieldLabel = (key: (typeof DEFAULT_FIELDS)[number]["key"]): string =>
  DEFAULT_FIELDS.find((field) => field.key === key)?.label ?? "";

// ---------- 作品之间的关系 ----------

export const RELATION_TYPES = [
  {
    value: "remake_of",
    // label 是“对方”在当前作品眼里的身份，inverseLabel 反过来。
    label: "原作",
    inverseLabel: "重制版",
    formLabel: "这是重制版，原作是",
  },
  {
    value: "remaster_of",
    label: "原作",
    inverseLabel: "复刻版",
    formLabel: "这是复刻版，原作是",
  },
  {
    value: "sequel_of",
    label: "前作",
    inverseLabel: "续作",
    formLabel: "这是续作，前作是",
  },
  {
    value: "prequel_of",
    label: "续作",
    inverseLabel: "前传",
    formLabel: "这是前传，后作是",
  },
  {
    value: "related",
    label: "相关",
    inverseLabel: "相关",
    formLabel: "相关的是",
  },
] as const satisfies readonly {
  value: string;
  label: string;
  inverseLabel: string;
  formLabel: string;
}[];

export type RelationType = (typeof RELATION_TYPES)[number]["value"];

export const RELATION_TYPE_IDS = RELATION_TYPES.map(
  (relation) => relation.value,
) as [RelationType, ...RelationType[]];
