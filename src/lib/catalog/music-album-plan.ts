// 重算时把公共目录里的唱片整个重新归一遍专辑（planAlbums）：先把条目按 music-albums.ts 的规矩归成一张张专辑（groupReleases），
// 再和库里现在的作品比，算出哪些要并、哪些要拆、哪些要改。只算、不写库，照着计划写库的在 scripts/catalog-rebuild.mts。
import { normalizeKey } from "../works/title-keys.ts";
import {
  albumWorkOf,
  byVotes,
  leadOf,
  sameByRule,
  type AlbumWork,
  type ReleaseInfo,
} from "./music-albums.ts";

/**
 * 把一组条目归成一张张专辑（并查集）。先并编号一样的，再按规矩并。
 * 按规矩并的时候，两边都已经带着专辑编号的，编号不一样就不并：那是两张专辑，中间那个没编号的条目跟着先并到的那一边。
 */
function groupReleases<T extends ReleaseInfo>(releases: readonly T[]): T[][] {
  const parent = releases.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const albumIds = releases.map((release) => new Set(release.albumId ? [release.albumId] : []));
  const union = (left: number, right: number): void => {
    const a = find(left);
    const b = find(right);
    if (a === b) return;
    if (
      albumIds[a].size > 0 &&
      albumIds[b].size > 0 &&
      ![...albumIds[a]].every((id) => albumIds[b].has(id))
    ) {
      return;
    }
    for (const id of albumIds[a]) albumIds[b].add(id);
    parent[a] = b;
  };

  // 编号一样的
  const byAlbum = new Map<string, number[]>();
  releases.forEach((release, index) => {
    if (release.albumId) byAlbum.set(release.albumId, [...(byAlbum.get(release.albumId) ?? []), index]);
  });
  for (const indexes of byAlbum.values()) indexes.slice(1).forEach((index) => union(indexes[0], index));

  // 标题一样的放在一桶里，再两两按规矩比（表演者的写法可以不一样，所以不能按“标题|表演者”分桶）：
  // 评价多的在前，先并到热的那一边
  const byTitle = new Map<string, number[]>();
  releases.forEach((release, index) => {
    if (!release.artist) return;
    const key = normalizeKey(release.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), index]);
  });
  for (const indexes of byTitle.values()) {
    const ordered = indexes.sort((a, b) => byVotes(releases[a], releases[b]));
    for (let i = 0; i < ordered.length; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        if (sameByRule(releases[ordered[i]], releases[ordered[j]])) union(ordered[i], ordered[j]);
      }
    }
  }

  const groups = new Map<number, T[]>();
  releases.forEach((release, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), release]);
  });
  // 热的专辑在前
  return [...groups.values()].sort((a, b) => byVotes(leadOf(a), leadOf(b)));
}

/** 目录里一个唱片的版本：一个豆瓣条目，连同它现在挂在哪个作品下。 */
export interface AlbumEdition extends ReleaseInfo {
  editionId: string;
  workId: string;
}

/** 一个唱片作品现在存着的几项。 */
export interface AlbumWorkState {
  id: string;
  title: string;
  // 作品层存着的资料：艺术家、专辑类型、首发年份、流派
  attributes: Record<string, unknown>;
  popularity: number | null;
  // 作品上记着的专辑编号（来源 douban-album），没有时是 null
  albumId: string | null;
  chineseName: string | null;
  aliases: string[];
  // 名字是人工核对过的（works.aliases_checked_at 有值）：那是作品自己的资料，不按版本的标题重算
  checked: boolean;
}

/** 一个版本要从现在的作品挪到留下的那个作品下。 */
export interface AlbumMove {
  editionId: string;
  from: string;
}

/** 一张专辑归好以后的样子。只有要动（有版本要挪、作品资料要改、要新建）的专辑才有这一份。 */
export interface AlbumGroupPlan {
  // 留下的作品。一组要单独成一个作品、组里现成的作品都跟着别的组走了（见 planAlbums）时是 null，要新建
  workId: string | null;
  work: AlbumWork;
  // 挪到它名下的版本
  moves: AlbumMove[];
  // 这一组全部的版本，挪的和不挪的
  editions: AlbumEdition[];
  // 其中和组里别的版本没有同一个专辑编号连着的版本的条目编号：它们是按标题、表演者并进来的，豆瓣没有把它们归进这张专辑。
  // 整组都没有同一个编号连着时，这一组整个是按规矩并的
  byRule: string[];
  // 版本都挪走了、跟着这一组走的作品：删掉它（别人自己在这个作品下录的版本还在时留着，见 catalog-rebuild.mts）。
  // 它的别名是按版本的标题、又名算出来的，版本挪走以后留下的作品会重算，不用带过去
  emptied: string[];
}

/** 整个目录重新归一遍要动什么。什么都不用动时是空的。 */
export interface AlbumPlan {
  groups: AlbumGroupPlan[];
}

// store/ 下的文件用得到这里的东西，这里不反过来引它：名字和资料自己比
const sameStrings = (mine: readonly string[], theirs: readonly string[]) =>
  mine.length === theirs.length && mine.every((name, index) => name === theirs[index]);

// 作品层的资料是平的一层，值都是文字或数字。值是 undefined 的键当作没有（存不进数据库）
const sameAttributes = (mine: Record<string, unknown>, theirs: Record<string, unknown>) => {
  const keys = (value: Record<string, unknown>) => Object.keys(value).filter((key) => value[key] !== undefined);
  const mineKeys = keys(mine);
  return (
    mineKeys.length === keys(theirs).length && mineKeys.every((key) => Object.hasOwn(theirs, key) && theirs[key] === mine[key])
  );
};

const sameWork = (state: AlbumWorkState | undefined, work: AlbumWork): boolean =>
  state !== undefined &&
  state.title === work.title &&
  sameAttributes(state.attributes, work.attributes) &&
  state.popularity === work.popularity &&
  state.albumId === work.albumId &&
  // 人工核对过的名字不动，不算对不上
  (state.checked || (state.chineseName === work.chineseName && sameStrings(state.aliases, work.aliases)));

/**
 * 把公共目录里的唱片按归专辑的规矩重新归一遍，算出要动什么。
 * 每一组留一个作品：组里排头那个版本（评价人数最多的）挂着的那一个。一个作品名下的版本分到了两组里，
 * 它跟着自己名下排头那个版本的那一组，另一组留组里别的作品，都没有就新建一个。
 * 留下的作品标题、资料（艺术家、专辑类型、首发年份、流派）、热度、别名按名下的版本重算（见 albumWorkOf）；人工核对过的名字不动。
 * 什么都不用改的组不在结果里。
 */
export function planAlbums(
  editions: readonly AlbumEdition[],
  works: readonly AlbumWorkState[],
): AlbumPlan {
  const groups = groupReleases(editions);
  const groupOf = new Map<string, AlbumEdition[]>();
  for (const group of groups) {
    for (const edition of group) groupOf.set(edition.subjectId, group);
  }
  // 每个作品名下的版本，和它跟着走的那一组（自己名下排头那个版本的那一组）
  const mine = new Map<string, AlbumEdition[]>();
  for (const edition of editions) {
    mine.set(edition.workId, [...(mine.get(edition.workId) ?? []), edition]);
  }
  const follows = new Map<string, AlbumEdition[]>();
  for (const [workId, list] of mine) follows.set(workId, groupOf.get(leadOf(list).subjectId) ?? []);

  const states = new Map(works.map((work) => [work.id, work]));
  const plan: AlbumPlan = { groups: [] };
  for (const group of groups) {
    const work = albumWorkOf(group);
    // 组里的作品，名下排头那个版本热的在前
    const candidates = [...new Set(group.map((edition) => edition.workId))].sort((a, b) =>
      byVotes(leadOf(mine.get(a)!), leadOf(mine.get(b)!)),
    );
    const lead = leadOf(group);
    const keep =
      candidates.find((workId) => workId === lead.workId && follows.get(workId) === group) ??
      candidates.find((workId) => follows.get(workId) === group) ??
      null;
    const moves = group
      .filter((edition) => edition.workId !== keep)
      .map((edition) => ({ editionId: edition.editionId, from: edition.workId }));
    if (keep === null || moves.length > 0 || !sameWork(states.get(keep), work)) {
      plan.groups.push({
        workId: keep,
        work,
        moves,
        editions: group,
        byRule: group
          .filter(
            (edition) =>
              !edition.albumId || !group.some((other) => other !== edition && other.albumId === edition.albumId),
          )
          .map((edition) => edition.subjectId),
        // 组里跟着这一组走、又没留下的作品，版本都挪到留下的那个作品下了
        emptied: candidates.filter((workId) => workId !== keep && follows.get(workId) === group),
      });
    }
  }
  return plan;
}
