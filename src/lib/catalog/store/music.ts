// 把一条豆瓣唱片的条目写进公共目录（importMusic）：一个条目是一个作品、一个版本，一起新建、一起刷新（见 subjects.ts）。
// 目录里的唱片不归并：同一张专辑的几个条目就是几个作品。以前并到一张专辑下的作品不动，它名下的版本靠版本名分得开。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import type { Database } from "../../../db/types.ts";
import type { DoubanMusic } from "../douban/music.ts";
import { toMusicRelease, withEditionName } from "../douban/music-release.ts";
import { followsSubject, findSubject, writeSubject } from "./subjects.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";

/**
 * 把一条豆瓣唱片的条目写进公共目录。一个条目是一个作品、一个版本，没导过就一起新建，导过的刷新（见 subjects.ts 的 writeSubject）：
 * 版本上的资料和原始资料换成现在的，作品的标题、艺术家、专辑类型、首发年份、流派、别名也都是条目上写的。
 * 原始资料按 mergeRaw 合（见 music-release.ts）：名次和流派标签只在榜单页上有，旧资料里从条目页读到的、这次没读到的也留着。
 * 版本名按作品的标题算（见 withEditionName）：作品跟着条目走时标题就是条目的标题，没有版本名；
 * 以前并到一张专辑下的作品不跟着换，名下几个条目靠版本名分得开。
 */
export async function importMusic(
  db: Database,
  music: DoubanMusic,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const release = toMusicRelease(music);
  const stored = await findSubject(db, "douban-music", music.subjectId);
  const raw = stored ? release.mergeRaw(stored.raw) : release.raw;
  const workTitle = stored && !followsSubject(stored) ? stored.workTitle : release.work.title;
  return writeSubject(
    db,
    stored,
    {
      source: "douban-music",
      subjectId: music.subjectId,
      templateId: "music",
      title: release.work.title,
      work: release.work.attributes,
      names: release.work,
      popularity: release.work.popularity,
      edition: withEditionName(release.attributes, raw.title, workTitle),
      raw,
      coverUrl: music.coverUrl,
    },
    options,
  );
}
