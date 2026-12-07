// 公共目录的封面：下载、存成记录、换掉原来的、补缺的。
// 封面挂在版本上：封面是某一次发行的图，是版本层的资料，作品自己不存封面。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { media, type Media } from "../../../db/schema.ts";
import type { Database } from "../../../db/types.ts";
import { MAX_UPLOAD_BYTES } from "../../images/config.ts";
import { imageFiles, processImage, storageKeys } from "../../images/pipeline.ts";
import { getStorage } from "../../storage/index.ts";
import type { Storage } from "../../storage/storage.ts";
import type { Adopted } from "../adopt.ts";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { findCover, findCoverId } from "./lookup.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";

/**
 * 图片服务器拒绝了这张封面（403 或 418）。
 * 这两个状态码是它防盗链、限流量时给的，不是这张图不存在；多半是下得太多，它开始限制了。
 */
export class CoverRefusedError extends Error {}

/**
 * 下载一张封面。图不存在、打不开或者太大时返回 null，网络错误照常抛出。
 * 服务器一报大小就超过上限的，不等它传完，内容都不下。
 * 被图片服务器拒绝时抛出 CoverRefusedError，调用方好停下来，别一张接一张地再去要。
 */
export async function downloadCover(
  url: string,
  { coverReferer, fetchImpl = fetch }: ImportOptions = {},
): Promise<Buffer | null> {
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      ...(coverReferer ? { Referer: coverReferer } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 403 || response.status === 418) {
    throw new CoverRefusedError(`图片服务器拒绝了封面（${response.status}）：${url}`);
  }
  if (!response.ok) return null;
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const data = Buffer.from(await response.arrayBuffer());
  return data.byteLength <= MAX_UPLOAD_BYTES && data.byteLength > 0 ? data : null;
}

/**
 * 把一张下载好的封面存成封面的记录，换掉原来的。
 * 做法和上传接口一样：先生成图片、写文件，最后才写数据库记录。
 * 目录里的封面只留中图和缩略图（见 src/lib/images/pipeline.ts 的 keepOriginal）：
 * 来源上的图多半比中图还小，原图占八成空间，界面上却只看中图和缩略图。
 * “原图”一栏指向中图，取原图的地址照样打得开，只是交出来的是中图。
 */
export async function storeCover(
  db: Database,
  editionId: string,
  input: Buffer,
  sourceUrl: string,
): Promise<Media> {
  const image = await processImage(input, { keepOriginal: false });
  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all(
    imageFiles(keys, image).map(([key, data]) => storage.put(key, data)),
  );

  const { row, stale } = await db.transaction(async (tx) => {
    const stale = await tx.delete(media).where(eq(media.editionId, editionId)).returning({
      id: media.id,
      originalKey: media.originalKey,
      mediumKey: media.mediumKey,
      thumbKey: media.thumbKey,
    });
    const [row] = await tx
      .insert(media)
      .values({
        id,
        editionId,
        width: image.width,
        height: image.height,
        originalKey: keys.original,
        originalMime: image.variants.original.mime,
        mediumKey: keys.medium,
        thumbKey: keys.thumb,
        bytes: image.variants.original.data.length,
        sourceUrl,
      })
      .returning();
    return { row, stale };
  });
  await removeFiles(storage, stale);
  return row;
}

/** 被换下来的封面的文件。记录删掉之后才轮到它们。 */
async function removeFiles(
  storage: Storage,
  rows: { id: string; originalKey: string; mediumKey: string; thumbKey: string }[],
): Promise<void> {
  // 原图和中图可能是同一个文件，按路径去重
  const keys = [
    ...new Set(rows.flatMap((row) => [row.originalKey, row.mediumKey, row.thumbKey])),
  ];
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`删除旧的封面文件失败：${keys[index]}`, result.reason);
    }
  });
}

/**
 * 导入时认了亲（见 adopt.ts）：换成目录版本的自己填的版本带着封面，记录已经在事务里删掉了，
 * 文件等提交之后再删。没有要删的就不去碰存储
 */
export async function removeAdoptedCovers(adopted: Adopted): Promise<void> {
  if (adopted.doomed.length > 0) await removeFiles(getStorage(), adopted.doomed);
}

/**
 * 封面没有就补一张。下载或处理失败不算导入失败，交给调用方记一条警告。
 * replaceChanged：来源上的图换了（地址和当初下载的那张不一样）就重新下载，换掉原来的。
 * 豆瓣的封面地址会变来变去，它的图片服务器又限流量，所以书的导入不开这个。
 * 录入时现场收录（按 ISBN、贴链接）也用它：资料先写进去，封面另外下。
 */
export async function ensureCover(
  db: Database,
  editionId: string,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged = false,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover">> {
  const kept = (coverMediaId: string | null) => ({ coverMediaId, coverAdded: false });
  if (options.skipCover || !coverUrl) return kept(null);
  const current = await findCover(db, editionId);
  // 已经有封面，而且不用管它换没换：不动
  if (current && !(replaceChanged && current.sourceUrl !== coverUrl)) return kept(current.id);
  const data = await downloadCover(coverUrl, options);
  // 新的没下到：原来有的话留着原来的
  if (!data) return kept(current?.id ?? null);
  const row = await storeCover(db, editionId, data, coverUrl);
  return { coverMediaId: row.id, coverAdded: true, replacedCover: current !== null };
}

/**
 * 补一张封面，没弄成也不抛出，交回原因（coverFailed）：没下到（断线、超时）、下到了却认不出这张图，都算。
 * 资料已经写进库里了，一张图不该让这一条导入算出错：版本留在目录里、界面上显示无图，下次再补（见 importEdition）。
 * 换图没换成的，原来那张还在。被图片服务器拒绝的照常抛出（CoverRefusedError），调用方要停下来，别一张接一张地再去要。
 */
export async function ensureCoverSoftly(
  db: Database,
  editionId: string,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged: boolean,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover" | "coverFailed">> {
  try {
    const cover = await ensureCover(db, editionId, coverUrl, options, replaceChanged);
    return { ...cover, coverFailed: null };
  } catch (error) {
    if (error instanceof CoverRefusedError) throw error;
    return {
      coverMediaId: await findCoverId(db, editionId),
      coverAdded: false,
      replacedCover: false,
      coverFailed: error instanceof Error ? error.message : String(error),
    };
  }
}
