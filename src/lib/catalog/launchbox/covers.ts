// LaunchBox 的一个条目名下有好几张封面（各个地区的盒装），这里挑一张：
// 国行、港版、台版在所有平台上都排最前面，其余的看平台上大陆玩家买得最多的是日版还是欧美版（见下面的说明）。
// 这里只算、不发请求。解析在 launchbox/metadata.ts，用它的地方在 launchbox/editions.ts。
import { IMAGE_URL, type LaunchBoxCover, type LaunchBoxEntry } from "./metadata.ts";


// 封面上标的是发售地区，比如 North America、Japan。大陆玩家在各个平台上买得最多的版本不一样，所以地区的先后跟着平台走：
// 电脑、Xbox、PS3/PS4/PS5、MD 这些平台上买得最多的是港版。LaunchBox 里标“香港”的封面很少（23 个条目），
// 而港版的封面和美版是同一张图，所以这些平台上欧美在前；
// 任天堂的全部机器和掌机、PSP/PSV、PS1/PS2、土星和 Dreamcast 上买得最多的是日版，日本排到欧美前面（见 japanCoverFirst）。
// 国行、港版、台版在所有平台上都在最前面。LaunchBox 的数据里现在没有标“台湾”的封面，留着是以后有了也排得上。

// 这些平台上大陆玩家买得最多的是日版。任天堂的机器名字都以 Nintendo 开头（超任除外），不用一个个列
const JAPAN_COVER_PLATFORMS: readonly string[] = [
  "Sony Playstation",
  "Sony Playstation 2",
  "Sony PSP",
  "Sony PSP Minis",
  "Sony Playstation Vita",
  "Sony PocketStation",
  "Sega Saturn",
  "Sega Dreamcast",
];

/** 这个平台的封面要不要日版优先。 */
function japanCoverFirst(platform: string): boolean {
  return (
    platform.startsWith("Nintendo ") ||
    platform.startsWith("Super Nintendo") ||
    JAPAN_COVER_PLATFORMS.includes(platform)
  );
}

// 国行、港版、台版之外的地区的先后，见下面两张单子。
// null 表示没标地区的封面，排在它出现的那一格。
const OTHER_REGIONS: readonly (string | null)[] = [
  "North America",
  "United States",
  "Canada",
  "World",
  // 没标地区的多半是这个条目最初传上去的那张，比后面那些单一国家的封面通用
  null,
  "Japan",
  "United Kingdom",
  "Australia",
  "Oceania",
  "Europe",
  "Korea",
  "Germany",
  "France",
  "Spain",
  "Italy",
  "The Netherlands",
  "Brazil",
  "Russia",
  "South America",
  "Sweden",
  "Norway",
  "Finland",
  "Greece",
];

const HOME_REGIONS: readonly string[] = ["China", "Hong Kong", "Taiwan"];

// 日版在前：任天堂的机器、PSP/PSV、PS1/PS2、土星、DC。日本从后面的单子里挪到最前面
const JAPAN_FIRST_ORDER: readonly (string | null)[] = [
  ...HOME_REGIONS,
  "Japan",
  "Asia",
  ...OTHER_REGIONS.filter((region) => region !== "Japan"),
];
// 欧美在前：电脑、Xbox、PS3/PS4/PS5、MD 这些。港版（亚版）在欧美前面，日本在没标地区的后面
const WESTERN_FIRST_ORDER: readonly (string | null)[] = [
  ...HOME_REGIONS,
  "Asia",
  ...OTHER_REGIONS,
];

/** 按一张单子查先后的函数：没列在单子里的排在最后。 */
function ranksOf(order: readonly (string | null)[]): (region: string | null) => number {
  const ranks = new Map<string | null, number>(order.map((region, index) => [region, index]));
  return (region) => ranks.get(region) ?? order.length;
}

const japanFirstRank = ranksOf(JAPAN_FIRST_ORDER);
const westernFirstRank = ranksOf(WESTERN_FIRST_ORDER);

/** 封面上标的地区在这个平台上排第几，小的在前。 */
const regionRank = (region: string | null, platform: string): number =>
  (japanCoverFirst(platform) ? japanFirstRank : westernFirstRank)(region);

export const coverUrl = (cover: LaunchBoxCover | null): string | null =>
  cover ? (cover.url ?? (cover.fileName ? `${IMAGE_URL}/${cover.fileName}` : null)) : null;

// 按字符的编码比先后，在哪台机器上、什么语言环境下排出来都一样
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 一个条目只用一张封面：有图的里面按地区的先后挑，先后看它所在的平台（见上面的两张单子）。
 * 同一个地区有好几张时取地址排在最前面的那张，不看它们在文件里的先后：
 * LaunchBox 每天导出的整包里，同一个条目的封面先后会变，按先后取的话今天选中这张、明天选中那张，
 * 同步就天天都有一批“换了图”的封面要重下，界面上也在几张之间跳来跳去。
 * 一张都没有时是 null，这个平台照样有一个版本，只是没有封面。
 */
export function pickCover(entry: LaunchBoxEntry): LaunchBoxCover | null {
  const usable = entry.covers.filter((cover) => cover.fileName || cover.url);
  return (
    usable.sort(
      (a, b) =>
        regionRank(a.region, entry.platform) - regionRank(b.region, entry.platform) ||
        byText(coverUrl(a) ?? "", coverUrl(b) ?? ""),
    )[0] ?? null
  );
}
