// 模板：一套字段，分作品、版本、藏品三层。表单、校验、筛选、展示都按它来。
//
// 这里写的是自带的那三个模板（书籍、唱片、游戏）和读写字段的工具，都是不查数据库的纯函数，
// 服务器、浏览器、脚本都能加载。公共目录里的资料是按这三个模板的字段存的，导入脚本也认它们，
// 所以自带的字段不能删改，用户只能往上加（见 fields.ts）。
// 自己建的模板全部字段都在数据库里，合成之后和自带的是同一种结构（TemplateDef）。
// 类别是另一回事：它是录入时选的分类，每个类别挑一个模板来用，见 src/lib/categories/model.ts。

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

export const FORMAT_FIELD: FieldDef = {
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

/** 字段取值放在哪一层：作品、版本，还是藏品。 */
export type Layer = "work" | "edition" | "item";

/**
 * 一个模板实际用的字段。表单、校验、筛选、展示都只认它。
 * 自带的模板直接就是这里的一份；用户加过字段或者自己建的模板，由 fields.ts 合成出同样的一份。
 */
export interface TemplateDef {
  /** 模板的编号。自带的三个是 book、music、game；自己建的是随机编号 */
  id: string;
  label: string;
  /** 有实体、数字两种形态。区分形态的模板，版本层第一项固定是形态 */
  hasFormat: boolean;
  /** 有作品层和版本层。只有自由添加（没选类别）没有 */
  hasEdition: boolean;
  work: FieldDef[];
  edition: FieldDef[];
  /** 藏品层字段。区分形态的模板按形态各给一套。 */
  item: FieldDef[] | Partial<Record<Format, FieldDef[]>>;
  /** 在卡片上单独显示成小标签的版本层字段，排在标题下面 */
  badges: string[];
  /** 卡片标题下方显示的字段 */
  subtitle: string[];
  /** 副标题的字段记在哪一层。版本层没有字段的模板（手办这类）用作品层的 */
  subtitleLayer: Exclude<Layer, "item">;
  /**
   * 版本层的这几个字段最能说明“这个人习惯收什么样的”，给一个作品的版本排序时用，靠前的优先。
   * 比如游戏先看平台、再看地区。没写的模板不按习惯排。
   */
  preference?: readonly string[];
  /** 打标签时点一下就能加上的几个 */
  suggestedTags: readonly string[];
  /**
   * 条码记在哪个字段：标品记在版本层（书的 ISBN、唱片的条码），自由添加记在藏品层的“条码”。
   * 没有这样的字段时是 null
   */
  barcodeKey: string | null;
  /** 新建类别、挑模板时，每个模板旁边的一句说明 */
  hint: string;
}

/** 版本层有没有要填的东西。都没有时保存会自动建一个默认版本，录入时不出“版本”这一步。 */
export const hasEditionFields = (template: TemplateDef): boolean =>
  template.hasFormat || template.edition.length > 0;

// ---------- 各模板共用的候选项 ----------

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
  // 怀旧的主机、掌机。LaunchBox 的数据里这些平台上也有带封面的正式发行版，按它自己的平台名对过来
  // （见 src/lib/catalog/launchbox.ts 的 PLATFORMS）
  { value: "saturn", label: "世嘉土星" },
  { value: "megadrive", label: "Mega Drive" },
  { value: "sms", label: "Master System" },
  { value: "gamegear", label: "Game Gear" },
  { value: "segacd", label: "Mega CD" },
  { value: "32x", label: "32X" },
  { value: "segacd32x", label: "Mega CD 32X" },
  { value: "sg1000", label: "SG-1000" },
  { value: "sc3000", label: "SC-3000" },
  { value: "pico", label: "Sega Pico" },
  { value: "fds", label: "FDS" },
  { value: "satellaview", label: "Satellaview" },
  { value: "64dd", label: "64DD" },
  { value: "virtualboy", label: "Virtual Boy" },
  { value: "gameandwatch", label: "Game & Watch" },
  { value: "pokemonmini", label: "Pokémon mini" },
  { value: "pocketstation", label: "PocketStation" },
  { value: "3do", label: "3DO" },
  { value: "pce", label: "PC Engine" },
  { value: "pce-cd", label: "PC Engine CD" },
  { value: "supergrafx", label: "SuperGrafx" },
  { value: "pcfx", label: "PC-FX" },
  { value: "neogeo-aes", label: "Neo Geo AES" },
  { value: "neogeo-cd", label: "Neo Geo CD" },
  { value: "ngp", label: "Neo Geo Pocket" },
  { value: "ngpc", label: "Neo Geo Pocket Color" },
  { value: "wonderswan", label: "WonderSwan" },
  { value: "wonderswan-color", label: "WonderSwan Color" },
  { value: "ngage", label: "N-Gage" },
  { value: "gp32", label: "GP32" },
  { value: "zodiac", label: "Tapwave Zodiac" },
  { value: "vmu", label: "Dreamcast VMU" },
  { value: "atari2600", label: "Atari 2600" },
  { value: "atari5200", label: "Atari 5200" },
  { value: "atari7800", label: "Atari 7800" },
  { value: "atari-xegs", label: "Atari XEGS" },
  { value: "jaguar", label: "Jaguar" },
  { value: "jaguar-cd", label: "Jaguar CD" },
  { value: "lynx", label: "Atari Lynx" },
  { value: "colecovision", label: "ColecoVision" },
  { value: "adam", label: "Coleco Adam" },
  { value: "intellivision", label: "Intellivision" },
  { value: "odyssey", label: "Odyssey" },
  { value: "odyssey2", label: "Odyssey²" },
  { value: "cdi", label: "CD-i" },
  { value: "videopac", label: "Videopac+" },
  { value: "channelf", label: "Channel F" },
  { value: "arcadia2001", label: "Arcadia 2001" },
  { value: "astrocade", label: "Astrocade" },
  { value: "vectrex", label: "Vectrex" },
  { value: "studio2", label: "Studio II" },
  { value: "adventurevision", label: "Adventure Vision" },
  { value: "supervision", label: "Supervision" },
  { value: "gamemaster", label: "Game Master" },
  { value: "gamecom", label: "Game.com" },
  { value: "megaduck", label: "Mega Duck" },
  { value: "gamepocket", label: "Game Pocket Computer" },
  { value: "scv", label: "Super Cassette Vision" },
  { value: "supervision8000", label: "Super Vision 8000" },
  { value: "pv1000", label: "PV-1000" },
  { value: "loopy", label: "Loopy" },
  { value: "creativision", label: "CreatiVision" },
  { value: "vsmile", label: "V.Smile" },
  { value: "socrates", label: "Socrates" },
  { value: "laseractive", label: "LaserActive" },
  { value: "actionmax", label: "Action Max" },
  { value: "hyperscan", label: "HyperScan" },
  { value: "gamewave", label: "GameWave" },
  { value: "xavixport", label: "XaviXPORT" },
  { value: "acan", label: "Super Acan" },
  { value: "nuon", label: "Nuon" },
  { value: "ouya", label: "Ouya" },
  { value: "vc4000", label: "VC 4000" },
  { value: "apf", label: "APF Imagination Machine" },
  { value: "othello-multivision", label: "Othello Multivision" },
  { value: "arcade", label: "街机" },
  { value: "taito-typex", label: "Taito Type X" },
  { value: "segamodel2", label: "Sega Model 2" },
  // 别的电脑和虚拟的机器
  { value: "mac", label: "Mac" },
  { value: "dos", label: "MS-DOS" },
  { value: "win31", label: "Windows 3.x" },
  { value: "apple2", label: "Apple II" },
  { value: "c64", label: "Commodore 64" },
  { value: "vic20", label: "VIC-20" },
  { value: "plus4", label: "Commodore Plus/4" },
  { value: "amiga", label: "Amiga" },
  { value: "amigacd32", label: "Amiga CD32" },
  { value: "zxspectrum", label: "ZX Spectrum" },
  { value: "amstrad-cpc", label: "Amstrad CPC" },
  { value: "gx4000", label: "GX4000" },
  { value: "msx", label: "MSX" },
  { value: "msx2", label: "MSX2" },
  { value: "pc88", label: "PC-88" },
  { value: "pc98", label: "PC-98" },
  { value: "sharp-x1", label: "Sharp X1" },
  { value: "fm7", label: "FM-7" },
  { value: "fmtowns-marty", label: "FM Towns Marty" },
  { value: "atari8bit", label: "Atari 8-bit" },
  { value: "atarist", label: "Atari ST" },
  { value: "ti994a", label: "TI-99/4A" },
  { value: "coco", label: "TRS-80 CoCo" },
  { value: "bbcmicro", label: "BBC Micro" },
  { value: "scummvm", label: "ScummVM" },
  { value: "pico8", label: "PICO-8" },
  { value: "wasm4", label: "WASM-4" },
  { value: "arduboy", label: "Arduboy" },
  { value: "web", label: "网页" },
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

// 豆瓣说明里的专辑类型归成的几类（见 src/lib/catalog/music-albums.ts 的 albumType）。少见的也留着，免得归不出来
const ALBUM_TYPES: readonly Option[] = [
  { value: "album", label: "专辑" },
  { value: "ep", label: "EP" },
  { value: "single", label: "单曲" },
  { value: "live", label: "现场" },
  { value: "compilation", label: "选集 / 合辑" },
  { value: "soundtrack", label: "原声" },
  { value: "cover", label: "翻唱" },
  { value: "demo", label: "小样" },
];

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

export const BUILT_IN: Record<BuiltInTemplateId, TemplateDef> = {
  game: {
    id: "game",
    label: "游戏",
    hint: "平台、版本名、地区。能搜到目录里的游戏",
    hasFormat: true,
    hasEdition: true,
    barcodeKey: "barcode",
    suggestedTags: ["想玩", "在玩", "已通关"],
    preference: ["platform", "region"],
    // 发行商是版本层的字段：同一个游戏在各个平台、各个地区是不同的发行商发的（见 launchbox.ts 的 editionAttributes）。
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
  },
  music: {
    id: "music",
    label: "唱片",
    hint: "艺术家、专辑类型、流派、媒体格式、厂牌。能搜到目录里的唱片",
    hasFormat: true,
    hasEdition: true,
    barcodeKey: "barcode",
    suggestedTags: ["想听", "常听"],
    preference: ["mediaFormat"],
    // 目录里的唱片，作品层的后三项和版本名都是从条目的资料里算出来的（见 src/lib/catalog/music-albums.ts）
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
  },
  book: {
    id: "book",
    label: "书籍",
    hint: "作者、出版社、出版年、ISBN。能搜到目录里的书，也能扫 ISBN",
    hasFormat: true,
    hasEdition: true,
    barcodeKey: "isbn",
    suggestedTags: ["想读", "在读", "已读"],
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
      // 可以只写到年或者年月，同入手日期（见 src/lib/partial-date.ts）。以前是只记年的数字“出版年份”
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
 * 没有选类别的藏品（自由添加）按它来记：只有藏品一层，上面只自带一个“条码”。
 * 它不是数据库里的模板，只是让“没有模板”也能走同一套读取字段的代码。
 */
export const FREE_TEMPLATE: TemplateDef = {
  id: "",
  label: "其他",
  hint: "",
  hasFormat: false,
  hasEdition: false,
  work: [],
  edition: [],
  // 扫到一个没查到的条码时记在这儿，下次再扫到同一个码就认得出（见 src/lib/barcode/resolve.ts）
  item: [{ key: "barcode", label: "条码", kind: "text" }],
  badges: [],
  subtitle: [],
  subtitleLayer: "edition",
  suggestedTags: [],
  barcodeKey: "barcode",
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

// ---------- 读取字段和格式化取值 ----------

export function isFormat(value: unknown): value is Format {
  return value === "physical" || value === "digital";
}

/** 某一层的字段清单。有形态的模板，版本层第一项固定是形态。 */
export function layerFields(
  template: TemplateDef,
  layer: Layer,
  format?: Format,
): FieldDef[] {
  if (layer === "work") return template.work;
  if (layer === "edition") {
    return template.hasFormat ? [FORMAT_FIELD, ...template.edition] : template.edition;
  }
  if (Array.isArray(template.item)) return template.item;
  // 区分形态的模板，没选形态之前先按实体显示。
  return template.item[format ?? "physical"] ?? [];
}

export function findField(
  template: TemplateDef,
  layer: Layer,
  key: string,
  format?: Format,
): FieldDef | undefined {
  return layerFields(template, layer, format).find((field) => field.key === key);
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
  template: TemplateDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string[] {
  const field = findField(template, layer, key, format);
  if (!field || !attributes) return [];
  return valueLabels(field, attributes[key]);
}

/** 从 attributes 里按字段取显示文字，取不到返回空串。 */
export function attrLabel(
  template: TemplateDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string {
  const field = findField(template, layer, key, format);
  if (!field || !attributes) return "";
  return fieldValueLabel(field, attributes[key]);
}

/**
 * 筛选栏里可以用的字段，加上形态。只收有候选项的字段，三层都算：作品的厂商、版本的平台、
 * 自己加在藏品上的单选（自带的模板在藏品层没有字段）。
 * 区分形态的模板，藏品层的字段跟着形态走。
 */
export function filterableFields(
  template: TemplateDef,
  format?: Format,
): { layer: Layer; field: FieldDef }[] {
  const pick = (layer: Layer) =>
    layerFields(template, layer, format)
      .filter((field) => field.filterable && field.options)
      .map((field) => ({ layer, field }));
  return [...pick("work"), ...pick("edition"), ...pick("item")];
}

// ---------- 卡片和联想里怎么显示 ----------

/** 卡片标题下面的小标签：badges 里写的字段在版本层上的取值。 */
export function badgeLabels(
  template: TemplateDef,
  edition: Record<string, unknown> | null | undefined,
): string[] {
  if (!edition) return [];
  return template.badges.flatMap((key) => attrLabels(template, "edition", edition, key));
}

/**
 * 标题下那一行：副标题字段在它所在那一层上的取值，用“ · ”连起来。
 * 副标题记在哪一层由模板说了算：多数模板在版本层，版本层没有字段的模板在作品层。
 */
export function subtitleLabel(
  template: TemplateDef,
  work?: Record<string, unknown> | null,
  edition?: Record<string, unknown> | null,
): string {
  const layer = template.subtitleLayer;
  const attributes = layer === "work" ? work : edition;
  if (!attributes) return "";
  return template.subtitle
    .map((key) => attrLabel(template, layer, attributes, key))
    .filter(Boolean)
    .join(" · ");
}

/**
 * 一个版本的说明：角标的字段在前，副标题在后，字段之间用“ · ”隔开，
 * 同一个字段的几个取值用顿号连着，比如“PS5、Steam · 标准版 · 港中版”。
 */
export function editionSummary(
  template: TemplateDef,
  edition: Record<string, unknown> | null | undefined,
): string {
  if (!edition) return "";
  return [
    ...template.badges.map((key) => attrLabel(template, "edition", edition, key)),
    // 副标题记在作品层的模板，这里取不到，自然就是空的
    ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
  ]
    .filter(Boolean)
    .join(" · ");
}
