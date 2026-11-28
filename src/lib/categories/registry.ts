// 类别和字段的唯一定义处。加字段、加类别只改这个文件：
// 表单、校验、筛选、展示都从这里读取。字段值存在 jsonb 的 attributes 里。

export type FieldKind =
  | "text"
  | "number"
  | "date"
  | "select"
  | "multiselect"
  | "boolean";

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** 必填 */
  required?: boolean;
  /** 输入框里的占位提示 */
  placeholder?: string;
  /** 数字字段的单位，比如 mm、g */
  unit?: string;
  /** select 和 multiselect 的候选项 */
  options?: readonly Option[];
  /** 除了候选项，还允许自己填写 */
  allowCustom?: boolean;
  /** 是否出现在筛选栏里 */
  filterable?: boolean;
}

export type Format = "physical" | "digital";

export const FORMAT_LABELS: Record<Format, string> = {
  physical: "实体",
  digital: "数字",
};

/** 形态固定存在版本层 attributes 的这个键里。 */
export const FORMAT_KEY = "format";

const FORMAT_FIELD: FieldDef = {
  key: FORMAT_KEY,
  label: "形态",
  kind: "select",
  required: true,
  filterable: true,
  options: [
    { value: "physical", label: FORMAT_LABELS.physical },
    { value: "digital", label: FORMAT_LABELS.digital },
  ],
};

export type CategoryId =
  | "game"
  | "music"
  | "movie"
  | "book"
  | "figure"
  | "toy"
  | "coin"
  | "medal"
  | "other";

export const CATEGORY_IDS = [
  "game",
  "music",
  "movie",
  "book",
  "figure",
  "toy",
  "coin",
  "medal",
  "other",
] as const;

export type Layer = "work" | "edition" | "item";

export interface CategoryDef {
  id: CategoryId;
  label: string;
  /** 有实体、数字两种形态 */
  hasFormat?: boolean;
  /** 有作品层和版本层。没有的话信息全部记在藏品层。 */
  hasEdition: boolean;
  work: FieldDef[];
  edition: FieldDef[];
  /** 藏品层字段。区分形态的类别按形态各给一套。 */
  item: FieldDef[] | Partial<Record<Format, FieldDef[]>>;
  /** 卡片角上显示的版本层字段 */
  badges: string[];
  /** 卡片标题下方显示的版本层字段 */
  subtitle: string[];
}

// ---------- 各类别共用的候选项 ----------

const GAME_PLATFORMS: readonly Option[] = [
  { value: "pc", label: "PC" },
  { value: "steam", label: "Steam" },
  { value: "epic", label: "Epic" },
  { value: "gog", label: "GOG" },
  { value: "ps5", label: "PS5" },
  { value: "ps4", label: "PS4" },
  { value: "ps3", label: "PS3" },
  { value: "ps2", label: "PS2" },
  { value: "ps1", label: "PS" },
  { value: "psp", label: "PSP" },
  { value: "vita", label: "PS Vita" },
  { value: "switch2", label: "Switch 2" },
  { value: "switch", label: "Switch" },
  { value: "wiiu", label: "Wii U" },
  { value: "wii", label: "Wii" },
  { value: "gamecube", label: "GameCube" },
  { value: "n64", label: "N64" },
  { value: "sfc", label: "SFC" },
  { value: "fc", label: "FC" },
  { value: "3ds", label: "3DS" },
  { value: "nds", label: "NDS" },
  { value: "gba", label: "GBA" },
  { value: "gbc", label: "GBC" },
  { value: "gb", label: "GB" },
  { value: "xbox-series", label: "Xbox Series X|S" },
  { value: "xbox-one", label: "Xbox One" },
  { value: "xbox360", label: "Xbox 360" },
  { value: "xbox", label: "Xbox" },
  { value: "dc", label: "Dreamcast" },
  { value: "ios", label: "iPhone / iPad" },
  { value: "android", label: "Android" },
];

const REGIONS: readonly Option[] = [
  { value: "cn", label: "国行" },
  { value: "hk", label: "港版" },
  { value: "hk-zh", label: "港中版" },
  { value: "tw", label: "台版" },
  { value: "jp", label: "日版" },
  { value: "us", label: "美版" },
  { value: "eu", label: "欧版" },
  { value: "kr", label: "韩版" },
  { value: "global", label: "全球" },
];

const DIGITAL_STORES: readonly Option[] = [
  { value: "steam", label: "Steam" },
  { value: "epic", label: "Epic" },
  { value: "gog", label: "GOG" },
  { value: "xbox", label: "Xbox / 微软商店" },
  { value: "psn", label: "PlayStation Store" },
  { value: "eshop", label: "Nintendo eShop" },
  { value: "app-store", label: "App Store" },
  { value: "google-play", label: "Google Play" },
  { value: "kindle", label: "Kindle" },
  { value: "apple-books", label: "Apple Books" },
  { value: "weread", label: "微信读书" },
  { value: "apple-music", label: "Apple Music" },
  { value: "netease-music", label: "网易云音乐" },
  { value: "qq-music", label: "QQ 音乐" },
];

const CONDITION_NEW_USED: readonly Option[] = [
  { value: "sealed", label: "全新未拆" },
  { value: "like_new", label: "近全新" },
  { value: "very_good", label: "轻微使用痕迹" },
  { value: "good", label: "明显使用痕迹" },
  { value: "poor", label: "有缺损" },
];

const RECORD_GRADE: readonly Option[] = [
  { value: "sealed", label: "全新未拆" },
  { value: "nm", label: "NM 近全新" },
  { value: "vgplus", label: "VG+" },
  { value: "vg", label: "VG" },
  { value: "g", label: "G 及以下" },
];

const YES_NO: readonly Option[] = [
  { value: "yes", label: "有" },
  { value: "no", label: "无" },
];

const DISC_FORMATS: readonly Option[] = [
  { value: "uhd", label: "4K UHD 蓝光" },
  { value: "blu-ray", label: "蓝光" },
  { value: "dvd", label: "DVD" },
];

const VIDEO_STORES: readonly Option[] = [
  { value: "apple-tv", label: "Apple TV" },
  { value: "prime-video", label: "Prime Video" },
  { value: "tencent-video", label: "腾讯视频" },
  { value: "iqiyi", label: "爱奇艺" },
  { value: "youku", label: "优酷" },
  { value: "bilibili", label: "哔哩哔哩" },
];

const ACCESSORIES: readonly Option[] = [
  { value: "complete", label: "齐全" },
  { value: "partial", label: "部分缺失" },
  { value: "missing", label: "全部缺失" },
];

/** 数字形态的藏品都记这两个字段。各家卖的数字版不一样，所以购买的商店按类别给候选项。 */
const digitalItemFields = (stores: readonly Option[]): FieldDef[] => [
  {
    key: "store",
    label: "购买的商店",
    kind: "select",
    options: stores,
    allowCustom: true,
    filterable: true,
  },
  { key: "account", label: "账号", kind: "text" },
];

const DIGITAL_ITEM_FIELDS: FieldDef[] = digitalItemFields(DIGITAL_STORES);

// ---------- 各类别的定义 ----------

export const CATEGORIES: Record<CategoryId, CategoryDef> = {
  game: {
    id: "game",
    label: "游戏",
    hasFormat: true,
    hasEdition: true,
    work: [
      { key: "series", label: "系列", kind: "text" },
      { key: "developer", label: "开发商", kind: "text" },
      { key: "publisher", label: "发行商", kind: "text" },
      { key: "firstReleaseYear", label: "首发年份", kind: "number" },
    ],
    edition: [
      {
        key: "platform",
        label: "平台",
        kind: "multiselect",
        required: true,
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
      { key: "releaseDate", label: "发行日期", kind: "date" },
      { key: "barcode", label: "条码", kind: "text" },
      {
        key: "storeId",
        label: "商店标识",
        kind: "text",
        placeholder: "如 Steam AppID，以后用来自动补全封面和信息",
      },
    ],
    item: {
      physical: [
        {
          key: "condition",
          label: "成色",
          kind: "select",
          options: CONDITION_NEW_USED,
          filterable: true,
        },
        {
          key: "codesUnused",
          label: "兑换码未使用",
          kind: "boolean",
        },
        { key: "contents", label: "内含物", kind: "text", placeholder: "如 特典、原声碟、设定集" },
      ],
      digital: DIGITAL_ITEM_FIELDS,
    },
    badges: ["platform"],
    subtitle: ["editionName", "region"],
  },
  music: {
    id: "music",
    label: "唱片",
    hasFormat: true,
    hasEdition: true,
    work: [{ key: "artist", label: "艺术家", kind: "text", required: true }],
    edition: [
      {
        key: "mediaFormat",
        label: "媒体格式",
        kind: "select",
        required: true,
        filterable: true,
        options: [
          { value: "cd", label: "CD" },
          { value: "sacd", label: "SACD" },
          { value: "lp", label: "LP" },
          { value: "ep", label: "EP" },
          { value: "single12", label: "12 寸单曲" },
          { value: "single7", label: "7 寸单曲" },
          { value: "cassette", label: "磁带" },
          { value: "digital", label: "数字专辑" },
        ],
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
    item: {
      physical: [
        {
          key: "discCondition",
          label: "碟片成色",
          kind: "select",
          options: RECORD_GRADE,
          filterable: true,
        },
        {
          key: "sleeveCondition",
          label: "封套成色",
          kind: "select",
          options: RECORD_GRADE,
        },
      ],
      digital: DIGITAL_ITEM_FIELDS,
    },
    badges: ["mediaFormat"],
    subtitle: ["region", "pressing"],
  },
  movie: {
    id: "movie",
    label: "电影",
    hasFormat: true,
    hasEdition: true,
    work: [
      { key: "director", label: "导演", kind: "text" },
      { key: "cast", label: "主演", kind: "text" },
      { key: "originalTitle", label: "原名", kind: "text" },
      { key: "releaseYear", label: "上映年份", kind: "number" },
      { key: "country", label: "制片国家 / 地区", kind: "text" },
      { key: "genre", label: "类型", kind: "text" },
    ],
    edition: [
      {
        key: "discFormat",
        label: "介质",
        kind: "select",
        required: true,
        filterable: true,
        options: DISC_FORMATS,
        allowCustom: true,
      },
      {
        key: "editionName",
        label: "版本名",
        kind: "text",
        placeholder: "如 导演剪辑版、铁盒版、标准收藏版",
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
        key: "subjectId",
        label: "条目编号",
        kind: "text",
        placeholder: "如 TMDB 或豆瓣的编号，以后用来自动补全",
      },
    ],
    item: {
      physical: [
        {
          key: "condition",
          label: "成色",
          kind: "select",
          options: CONDITION_NEW_USED,
          filterable: true,
        },
        { key: "codesUnused", label: "兑换码未使用", kind: "boolean" },
        { key: "contents", label: "内含物", kind: "text", placeholder: "如 明信片、小册子" },
      ],
      digital: digitalItemFields(VIDEO_STORES),
    },
    badges: ["discFormat"],
    subtitle: ["editionName", "region"],
  },
  book: {
    id: "book",
    label: "书籍",
    hasFormat: true,
    hasEdition: true,
    work: [
      { key: "author", label: "作者", kind: "text", required: true },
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
      { key: "publishYear", label: "出版年份", kind: "number" },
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
    item: {
      physical: [
        {
          key: "condition",
          label: "成色",
          kind: "select",
          options: CONDITION_NEW_USED,
          filterable: true,
        },
        {
          key: "signed",
          label: "签名或题词",
          kind: "select",
          options: YES_NO,
          filterable: true,
        },
      ],
      digital: DIGITAL_ITEM_FIELDS,
    },
    badges: ["binding"],
    subtitle: ["publisher", "publishYear", "translator"],
  },
  figure: {
    id: "figure",
    label: "手办",
    hasEdition: true,
    work: [
      { key: "character", label: "角色", kind: "text" },
      { key: "origin", label: "出处作品", kind: "text" },
      { key: "manufacturer", label: "厂商", kind: "text" },
      { key: "series", label: "系列", kind: "text" },
    ],
    edition: [
      {
        key: "scale",
        label: "比例",
        kind: "select",
        options: [
          { value: "1/4", label: "1/4" },
          { value: "1/6", label: "1/6" },
          { value: "1/7", label: "1/7" },
          { value: "1/8", label: "1/8" },
          { value: "1/10", label: "1/10" },
          { value: "1/12", label: "1/12" },
          { value: "prize", label: "景品" },
          { value: "nendoroid", label: "粘土人" },
          { value: "garage-kit", label: "GK 白模" },
        ],
        allowCustom: true,
        filterable: true,
      },
      {
        key: "material",
        label: "材质",
        kind: "multiselect",
        options: [
          { value: "pvc", label: "PVC" },
          { value: "abs", label: "ABS" },
          { value: "resin", label: "树脂" },
          { value: "polystone", label: "宝丽石" },
          { value: "cloth", label: "布料" },
        ],
        allowCustom: true,
      },
      {
        key: "releaseVersion",
        label: "版本",
        kind: "select",
        options: [
          { value: "first", label: "初版" },
          { value: "rerun", label: "再版" },
          { value: "repaint", label: "重涂版" },
          { value: "limited", label: "限定" },
        ],
        filterable: true,
      },
      { key: "releaseDate", label: "发售日期", kind: "date" },
      { key: "jan", label: "JAN 条码", kind: "text" },
    ],
    item: [
      {
        key: "customized",
        label: "改造过",
        kind: "select",
        options: YES_NO,
      },
      { key: "accessories", label: "配件", kind: "select", options: ACCESSORIES },
      {
        key: "boxCondition",
        label: "盒况",
        kind: "select",
        options: [
          { value: "good", label: "完好" },
          { value: "minor", label: "轻微压痕" },
          { value: "damaged", label: "明显破损" },
          { value: "none", label: "没有盒子" },
        ],
      },
    ],
    badges: ["scale"],
    subtitle: ["releaseVersion"],
  },
  toy: {
    id: "toy",
    label: "玩具",
    hasEdition: true,
    work: [
      { key: "brand", label: "品牌", kind: "text" },
      { key: "series", label: "系列", kind: "text" },
    ],
    edition: [
      { key: "productNo", label: "产品编号", kind: "text" },
      { key: "releaseYear", label: "发售年份", kind: "number" },
    ],
    item: [
      {
        key: "condition",
        label: "成色",
        kind: "select",
        options: CONDITION_NEW_USED,
        filterable: true,
      },
      { key: "opened", label: "已开封", kind: "boolean" },
      { key: "accessories", label: "配件", kind: "select", options: ACCESSORIES },
    ],
    badges: [],
    subtitle: ["releaseYear"],
  },
  coin: {
    id: "coin",
    label: "古钱币",
    hasEdition: true,
    work: [
      { key: "era", label: "朝代 / 国家", kind: "text" },
      { key: "denomination", label: "面额", kind: "text" },
      { key: "mint", label: "铸局 / 造币厂", kind: "text" },
    ],
    edition: [
      {
        key: "variety",
        label: "版别",
        kind: "text",
        placeholder: "如 母钱、样钱、雕母、普通流通",
      },
      {
        key: "material",
        label: "材质",
        kind: "select",
        options: [
          { value: "bronze", label: "铜" },
          { value: "brass", label: "黄铜" },
          { value: "iron", label: "铁" },
          { value: "lead", label: "铅" },
          { value: "silver", label: "银" },
          { value: "gold", label: "金" },
          { value: "paper", label: "纸" },
        ],
        allowCustom: true,
        filterable: true,
      },
      { key: "year", label: "年份", kind: "text" },
    ],
    item: [
      { key: "diameterMm", label: "直径", kind: "number", unit: "mm" },
      { key: "weightG", label: "重量", kind: "number", unit: "g" },
      {
        key: "grade",
        label: "品相 / 评级",
        kind: "text",
        placeholder: "如 公博 82、PCGS MS63、未评级",
      },
      { key: "certNo", label: "评级编号", kind: "text" },
    ],
    badges: [],
    subtitle: ["variety"],
  },
  medal: {
    id: "medal",
    label: "勋章",
    hasEdition: true,
    work: [
      { key: "issuer", label: "授予机构", kind: "text" },
      { key: "country", label: "国家", kind: "text" },
      { key: "level", label: "级别", kind: "text" },
    ],
    edition: [
      { key: "version", label: "版本", kind: "text" },
      { key: "era", label: "年代", kind: "text" },
    ],
    item: [
      {
        key: "material",
        label: "材质",
        kind: "select",
        options: [
          { value: "gold", label: "金" },
          { value: "silver", label: "银" },
          { value: "bronze", label: "铜" },
          { value: "enamel", label: "珐琅" },
          { value: "iron", label: "铁" },
        ],
        allowCustom: true,
        filterable: true,
      },
      {
        key: "condition",
        label: "品相",
        kind: "select",
        options: RECORD_GRADE,
      },
      { key: "ribbon", label: "绶带", kind: "text" },
      { key: "serialNo", label: "编号", kind: "text" },
    ],
    badges: [],
    subtitle: ["era"],
  },
  other: {
    id: "other",
    label: "手作 / 其他",
    hasEdition: false,
    work: [],
    edition: [],
    item: [
      { key: "madeOn", label: "制作日期", kind: "date" },
      { key: "materials", label: "材料", kind: "text" },
    ],
    badges: [],
    subtitle: [],
  },
};

export const CATEGORY_LIST: readonly CategoryDef[] = CATEGORY_IDS.map(
  (id) => CATEGORIES[id],
);

export function getCategory(id: string | undefined | null): CategoryDef | undefined {
  return id ? CATEGORIES[id as CategoryId] : undefined;
}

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
    label: "相关作品",
    inverseLabel: "相关作品",
    formLabel: "相关作品是",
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

// ---------- 读取字段和格式化取值 ----------

export function isFormat(value: unknown): value is Format {
  return value === "physical" || value === "digital";
}

/** 某一层的字段清单。有形态的类别，版本层第一项固定是形态。 */
export function layerFields(
  category: CategoryDef,
  layer: Layer,
  format?: Format,
): FieldDef[] {
  if (layer === "work") return category.work;
  if (layer === "edition") {
    return category.hasFormat ? [FORMAT_FIELD, ...category.edition] : category.edition;
  }
  if (Array.isArray(category.item)) return category.item;
  // 区分形态的类别，没选形态之前先按实体显示。
  return category.item[format ?? "physical"] ?? [];
}

export function findField(
  category: CategoryDef,
  layer: Layer,
  key: string,
  format?: Format,
): FieldDef | undefined {
  return layerFields(category, layer, format).find((field) => field.key === key);
}

/** 单个取值的显示文字：候选项用标签，自定义的照原样显示。 */
export function valueLabel(field: FieldDef, value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (field.kind === "boolean") return value ? "是" : "否";
  const text = String(value);
  const unit = field.unit ? ` ${field.unit}` : "";
  return field.options?.find((option) => option.value === text)?.label ?? text + unit;
}

/** 字段取值的显示文字，多选的每个取值算一项，空值不占位。 */
export function valueLabels(field: FieldDef, value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values
    .map((item) => valueLabel(field, item))
    .filter(Boolean);
}

/** 字段取值的显示文字，多选的用“、”连起来。 */
export function fieldValueLabel(field: FieldDef, value: unknown): string {
  return valueLabels(field, value).join("、");
}

/** 从 attributes 里按字段取出所有显示文字，字段不存在时返回空数组。 */
export function attrLabels(
  category: CategoryDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string[] {
  const field = findField(category, layer, key, format);
  if (!field || !attributes) return [];
  return valueLabels(field, attributes[key]);
}

/** 从 attributes 里按字段取显示文字，取不到返回空串。 */
export function attrLabel(
  category: CategoryDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string {
  const field = findField(category, layer, key, format);
  if (!field || !attributes) return "";
  return fieldValueLabel(field, attributes[key]);
}

/**
 * 筛选栏里可以用的字段，加上形态。只收有候选项的字段。
 * 区分形态的类别，藏品层的字段跟着形态走。
 */
export function filterableFields(
  category: CategoryDef,
  format?: Format,
): { layer: "edition" | "item"; field: FieldDef }[] {
  const pick = (layer: "edition" | "item") =>
    layerFields(category, layer, format)
      .filter((field) => field.filterable && field.options)
      .map((field) => ({ layer, field }));
  return [...pick("edition"), ...pick("item")];
}

/** 自定义的“名称 – 值”，没有类别字段可用的藏品用它补充信息。 */
export interface CustomAttribute {
  name: string;
  value: string;
}

/** 手作 / 其他这类没有类别字段的藏品，可以自由添加名称和值。 */
export function allowsCustomAttributes(category: CategoryDef): boolean {
  return !category.hasEdition;
}

/** 存放自定义“名称 – 值”的键。 */
export const CUSTOM_KEY = "custom";
