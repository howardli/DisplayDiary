// 把豆瓣音乐的热门唱片导进公共目录，录入时可以直接引用。一张专辑是一个作品，带一张封面，
// 下面还有一个默认版本，什么都不填：是实体还是数字、是 CD 还是黑胶，录入的人在表单里自己选。
//
// 用法：
//   npm run catalog:music                                  Top 250
//   npm run catalog:music -- --tag 摇滚,民谣,爵士,古典      再加上这些流派里听过的人最多的唱片
//   npm run catalog:music -- --tag 爵士 --pages 10          每个流派取前几页，一页 20 张
//   npm run catalog:music -- --file music.json             从准备好的 JSON 导入，不访问豆瓣
// 都可以加 --limit 50（本次最多新导入多少条）和 --no-covers（只写资料，不下载封面）。
//
// 流派页按“听过的人数”排序来取，不按评分：按评分排的话，排在前面的都是只有几百人评价的现场和 EP。
// 取回来的还要过一道门槛（评分和评价人数，见 src/lib/catalog/douban-music.ts）。
// Top 250 和流派页上重复的唱片只导一次，名次和流派标签合在一起记。
//
// 可以重复运行：导过的只更新资料，封面有了就不动。
// 访问豆瓣的规矩（放慢速度、被拦就停、如实标明身份）写在 scripts/lib/douban-page.mts 里。
import { readFile } from "node:fs/promises";
import {
  isClassic,
  mergeMusic,
  parseMusicListPage,
  toMusicWork,
  type DoubanMusic,
} from "../src/lib/catalog/douban-music.ts";
import { importWork, type ImportOptions } from "../src/lib/catalog/store.ts";
import { openDb, option } from "./lib/cli.mts";
import {
  BlockedError,
  fetchPage,
  NotFoundError,
  reportBlocked,
} from "./lib/douban-page.mts";
import { importWorks, tallyLine, type Tally } from "./lib/import-works.mts";

const USAGE =
  "用法：npm run catalog:music [-- --tag 摇滚,民谣 [--pages 5] | --file <json> | --limit <条数> | --no-covers]";

// Top 250 一页 25 张，一共 10 页；标签页一页 20 张
const TOP_PAGE_SIZE = 25;
const TOP_PAGES = 10;
const TAG_PAGE_SIZE = 20;

const file = option("--file");
const tags = option("--tag")
  ?.split(/[，,]/)
  .map((tag) => tag.trim())
  .filter(Boolean);
const tagPages = Number(option("--pages") ?? "5");
const limit = Number(option("--limit") ?? "0");
const skipCover = process.argv.includes("--no-covers");
if (
  Number.isNaN(tagPages) ||
  tagPages < 1 ||
  tagPages > 50 ||
  Number.isNaN(limit) ||
  limit < 0
) {
  console.error(USAGE);
  process.exit(1);
}

const options: ImportOptions = { skipCover, coverReferer: "https://music.douban.com/" };

// 除了编号和唱片名，其余都不知道的一条
const emptyMusic: DoubanMusic = {
  subjectId: "",
  title: "",
  originalTitle: null,
  artist: null,
  releaseDate: null,
  descriptors: [],
  genre: null,
  coverUrl: null,
  rating: null,
  votes: null,
  rank: null,
  tags: [],
};

const { db, close } = openDb();
const started = Date.now();
// 被豆瓣拦下来的话这里是空的，最后只报用时
let tally: Tally | undefined;

try {
  if (file) {
    const rows: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${file} 里应该是一个数组`);
    console.log(`从 ${file} 导入 ${rows.length} 条…`);
    const music = (rows as Partial<DoubanMusic>[]).flatMap((row) => {
      if (!row?.subjectId || !row.title) {
        console.warn("跳过一条：缺少 subjectId 或 title", row);
        return [];
      }
      return [
        {
          ...emptyMusic,
          ...row,
          subjectId: String(row.subjectId),
          descriptors: row.descriptors ?? [],
          tags: row.tags ?? [],
        },
      ];
    });
    tally = await importWorks(db, music, toMusicWork, importWork, options, limit);
  } else {
    // 同一张唱片可能在 Top 250 和好几个流派页上都出现，合成一条
    const found = new Map<string, DoubanMusic>();
    const add = (items: DoubanMusic[]) => {
      for (const item of items) {
        found.set(item.subjectId, mergeMusic(found.get(item.subjectId), item));
      }
      // 一条都读不出来，通常是页面变了，后面的也不用看了
      return items.length > 0;
    };

    for (let page = 0; page < TOP_PAGES; page++) {
      console.log(`读取 Top 250 的第 ${page + 1} 页…`);
      const start = page * TOP_PAGE_SIZE;
      const html = await fetchPage(`https://music.douban.com/top250?start=${start}`);
      if (!add(parseMusicListPage(html, { start }))) break;
    }
    const inTop = found.size;

    let passed = 0;
    let rejected = 0;
    for (const tag of tags ?? []) {
      for (let page = 0; page < tagPages; page++) {
        console.log(`读取“${tag}”里听过的人最多的第 ${page + 1} 页…`);
        const html = await fetchPage(
          `https://music.douban.com/tag/${encodeURIComponent(tag)}?type=O&start=${page * TAG_PAGE_SIZE}`,
        );
        const items = parseMusicListPage(html, { tag });
        if (items.length === 0) break;
        // 不够门槛的不导。它在 Top 250 里的话，上面已经收进来了
        const classics = items.filter(isClassic);
        passed += classics.length;
        rejected += items.length - classics.length;
        add(classics);
      }
    }
    if (rejected > 0) {
      console.log(`流派页上有 ${rejected} 张的评分或评价人数不够门槛，没有要。`);
    }
    const fromTags = `Top 250 有 ${inTop} 张，流派页上够得上门槛的有 ${passed} 张，其中有的两边都有`;
    console.log(
      `一共 ${found.size} 张唱片：${tags?.length ? fromTags : "都来自 Top 250"}。开始逐个导入…`,
    );
    tally = await importWorks(db, [...found.values()], toMusicWork, importWork, options, limit);
  }
} catch (error) {
  // 被拦，或者标签页不存在了
  if (!(error instanceof BlockedError || error instanceof NotFoundError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    tally
      ? `${tallyLine(tally, "张", skipCover)}，用时 ${seconds} 秒。`
      : `用时 ${seconds} 秒。`,
  );
  await close();
}
