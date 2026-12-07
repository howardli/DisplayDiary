// 把一条豆瓣唱片的条目写进公共目录（importMusic），连同一张专辑的作品怎么找、怎么新建、怎么按名下的版本重算。
// 一个条目是一个版本，专辑才是作品（怎么算同一张专辑见 ../music-albums.ts）。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { editions, externalIds, works } from "../../../db/schema.ts";
import type { Database, Tx } from "../../../db/types.ts";
import { normalizeKey, samePerson } from "../../works/title-keys.ts";
import { adoptOwnThings, nothingAdopted } from "../adopt.ts";
import type { DoubanMusic } from "../douban/music.ts";
import {
  albumWorkOf,
  joinsAlbum,
  releaseInfo,
  withEditionName,
  type AlbumWork,
  type ReleaseInfo,
} from "../music-albums.ts";
import { ensureCover, removeAdoptedCovers } from "./covers.ts";
import { findWork, sameData } from "./lookup.ts";
import { retitleItems } from "./shared.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";
import { toMusicRelease } from "../douban/music-release.ts";

/**
 * 一个作品名下从豆瓣导进来的唱片版本（公共目录里的），连同它现在存着的版本层资料和归专辑要用的几项（见 releaseInfo）。
 * 别人自己在这个作品下录的版本不算：它们的资料不来自豆瓣。
 */
async function albumEditions(
  tx: Tx,
  where: SQL,
): Promise<(ReleaseInfo & { editionId: string; workId: string; attributes: Record<string, unknown> })[]> {
  const rows = await tx
    .select({
      editionId: editions.id,
      workId: editions.workId,
      attributes: editions.attributes,
      subjectId: externalIds.externalId,
      // 曲目和简介很长，归专辑用不着，不取
      raw: sql<Record<string, unknown>>`${externalIds.raw} - 'tracks' - 'summary'`,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(and(eq(externalIds.source, "douban-music"), isNull(editions.ownerSpaceId), where));
  return rows.map((row) => ({
    editionId: row.editionId,
    workId: row.workId,
    attributes: row.attributes,
    ...releaseInfo(row.subjectId, row.raw),
  }));
}

/**
 * 一个新的条目该归到哪张专辑的作品下，找不到时是 null。
 * 豆瓣给了专辑编号、目录里已经有这张专辑的，就是它（编号记在作品上，来源 douban-album）。
 * 再按标题和表演者在公共目录的唱片作品里找候选，候选名下有一个版本和这张是同一张专辑的，就归到它下面（见 joinsAlbum）。
 * 只在公共目录里找，不去动别人自己录的作品。公共目录里的唱片作品不到一万个，每次整个读一遍。
 */
async function findAlbumWork(tx: Tx, release: ReleaseInfo): Promise<string | null> {
  if (release.albumId) {
    const known = await findWork(tx, "douban-album", release.albumId);
    if (known) return known.workId;
  }
  // 没有表演者就没法按规矩确认是同一张专辑
  if (!release.artist) return null;
  const titleKey = normalizeKey(release.title);
  const rows = await tx
    .select({
      id: works.id,
      title: works.title,
      artist: sql<string | null>`${works.attributes} ->> 'artist'`,
    })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "music")));
  // 表演者按 samePerson 比，写法可以不一样（见 title-keys.ts）
  const candidates = rows
    .filter((row) => normalizeKey(row.title) === titleKey && samePerson(row.artist, release.artist))
    .map((row) => row.id);
  if (candidates.length === 0) return null;
  const siblings = await albumEditions(tx, inArray(editions.workId, candidates));
  return (
    candidates.find((workId) => joinsAlbum(release, siblings.filter((sibling) => sibling.workId === workId))) ??
    null
  );
}

/**
 * 豆瓣的专辑编号记在作品上。同一个编号只能记在一个作品上：已经有别的作品记着时不重复记，
 * 那是同一张专辑分在了两个作品下，留给重算去并（见 catalog-rebuild.mts）。
 */
async function rememberAlbumId(tx: Tx, workId: string, albumId: string | null): Promise<void> {
  if (!albumId) return;
  await tx
    .insert(externalIds)
    .values({ source: "douban-album", externalId: albumId, workId, raw: {} })
    .onConflictDoNothing();
}

/** 新建一张专辑的作品。 */
async function createAlbumWork(tx: Tx, work: AlbumWork): Promise<string> {
  const [created] = await tx
    .insert(works)
    .values({
      title: work.title,
      templateId: "music",
      attributes: work.attributes,
      popularity: work.popularity,
    })
    .returning({ id: works.id });
  await rememberAlbumId(tx, created.id, work.albumId);
  return created.id;
}

/**
 * 按名下的版本重算一张专辑的作品：标题、艺术家、专辑类型和流派跟着评价人数最多的那个版本，首发年份取最早的，热度取最大的，
 * 豆瓣的专辑编号记到作品上，别名按版本的标题、又名算（见 albumWorkOf，唱片不挑中文名）。标题变了，藏品跟着改：藏品的展示标题等于作品标题。
 * 名下每个版本的“版本名”也按作品的标题算（见 editionNameOf）：标题变了，或者哪个版本是刚导进来的，就重算。
 * 人工核对过的名字不动。交回有没有东西变了。
 */
async function refreshAlbumWork(tx: Tx, workId: string): Promise<boolean> {
  const siblings = await albumEditions(tx, eq(editions.workId, workId));
  if (siblings.length === 0) return false;
  const next = albumWorkOf(siblings);
  const [work] = await tx
    .select({
      title: works.title,
      attributes: works.attributes,
      popularity: works.popularity,
      chineseName: works.chineseName,
      aliases: works.aliases,
      checkedAt: works.aliasesCheckedAt,
    })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  if (!work) return false;
  const changed =
    work.title !== next.title ||
    work.popularity !== next.popularity ||
    !sameData(work.attributes, next.attributes);
  // 名字是算出来的，不是人工核对过的才写
  const names =
    work.checkedAt === null &&
    (work.chineseName !== next.chineseName || !sameData(work.aliases, next.aliases));
  if (changed || names) {
    await tx
      .update(works)
      .set({
        title: next.title,
        attributes: next.attributes,
        popularity: next.popularity,
        ...(names ? { chineseName: next.chineseName, aliases: next.aliases } : {}),
      })
      .where(eq(works.id, workId));
  }
  if (work.title !== next.title) await retitleItems(tx, workId, next.title);
  let renamed = false;
  for (const sibling of siblings) {
    const attributes = withEditionName(sibling.attributes, sibling.title, next.title);
    if (sameData(sibling.attributes, attributes)) continue;
    renamed = true;
    await tx.update(editions).set({ attributes }).where(eq(editions.id, sibling.editionId));
  }
  await rememberAlbumId(tx, workId, next.albumId);
  return changed || names || renamed;
}

/**
 * 把一条豆瓣唱片的条目写进公共目录。一个条目是一个版本，归到同一张专辑的作品下（怎么算同一张见 music-albums.ts），
 * 目录里还没有这样的作品就新建一个。写法和书一样（见 importBook）。
 * 之前导过的更新版本上的资料和原始资料，再按名下的版本把作品重算一遍（见 refreshAlbumWork）；资料和库里的一模一样就不动。
 * 版本名按作品的标题算（见 editionNameOf）：条目的标题和作品的不一样时，记下条目自己的标题。
 * 封面挂在版本上，有了就不动。作品自己不存封面：界面上给它显示的图取它最早的那个有封面的版本。
 * 入了库就不删：只写、只改。
 */
export async function importMusic(
  db: Database,
  music: DoubanMusic,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const release = toMusicRelease(music);
  const { workId, editionId, created, changed, adopted } = await db.transaction(async (tx) => {
    // 这个条目导过没有
    const [existing] = await tx
      .select({
        id: externalIds.id,
        editionId: externalIds.editionId,
        raw: externalIds.raw,
        attributes: editions.attributes,
        workId: editions.workId,
        workTitle: works.title,
      })
      .from(externalIds)
      .innerJoin(editions, eq(externalIds.editionId, editions.id))
      .innerJoin(works, eq(editions.workId, works.id))
      .where(
        and(
          eq(externalIds.source, "douban-music"),
          eq(externalIds.externalId, music.subjectId),
        ),
      )
      .limit(1);
    if (existing?.editionId) {
      const raw = release.mergeRaw(existing.raw ?? {});
      // 版本名按作品现在的标题算；作品的标题这次变了的话，下面 refreshAlbumWork 会连名下别的版本一起重算
      const attributes = withEditionName(release.attributes, raw.title, existing.workTitle);
      const same = sameData(existing.attributes, attributes) && sameData(existing.raw ?? {}, raw);
      if (!same) {
        // 只改公共目录里的版本：别人自己录的版本不归来源管
        await tx
          .update(editions)
          .set({ attributes })
          .where(and(eq(editions.id, existing.editionId), isNull(editions.ownerSpaceId)));
        await tx
          .update(externalIds)
          .set({ raw, fetchedAt: new Date() })
          .where(eq(externalIds.id, existing.id));
      }
      const workChanged = await refreshAlbumWork(tx, existing.workId);
      return {
        workId: existing.workId,
        editionId: existing.editionId,
        created: false,
        changed: !same || workChanged,
        adopted: nothingAdopted(),
      };
    }

    const info = releaseInfo(music.subjectId, release.raw);
    const workId =
      (await findAlbumWork(tx, info)) ?? (await createAlbumWork(tx, albumWorkOf([info])));
    const [edition] = await tx
      .insert(editions)
      .values({ workId, attributes: release.attributes })
      .returning({ id: editions.id });
    await tx
      .insert(externalIds)
      .values({
        source: "douban-music",
        externalId: music.subjectId,
        editionId: edition.id,
        raw: release.raw,
      })
      .onConflictDoNothing();
    // 同一张专辑又多了一个版本：标题、艺术家、热度按名下的版本重算，豆瓣的专辑编号记到作品上
    await refreshAlbumWork(tx, workId);
    // 目录里新收录了这张唱片（或者它的又一个版本）：各空间自己录的同一样东西并过来，见 adopt.ts
    const adopted = await adoptOwnThings(tx, workId);
    return { workId, editionId: edition.id, created: true, changed: true, adopted };
  });

  // 认亲换掉的自己填的版本带着封面：文件在这里删。放在补封面之前，封面下失败也不留下没人引用的文件
  await removeAdoptedCovers(adopted);
  const cover = await ensureCover(db, editionId, music.coverUrl, options);
  return { workId, editionId, coverMediaId: cover.coverMediaId, coverAdded: cover.coverAdded, created, changed };
}
