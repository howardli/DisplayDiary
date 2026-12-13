// 公共目录的封面：下载、存成记录、换掉原来的、补缺的。
// 封面挂在版本上：封面是某一次发行的图，是版本层的资料，作品自己不存封面。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { and, eq, isNull } from "drizzle-orm";
import { media, type Media } from "../../../db/schema.ts";
import type { Database } from "../../../db/types.ts";
import { MAX_UPLOAD_BYTES } from "../../images/config.ts";
import { imageFiles, processImage, storageKeys, WEBP } from "../../images/pipeline.ts";
import { getStorage } from "../../storage/index.ts";
import type { Storage } from "../../storage/storage.ts";
import { FETCH_TIMEOUT_MS } from "../douban/throttle.ts";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { findCover, findCoverId } from "./lookup.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";

/** 一张封面记录里指着文件的几栏。记录删掉时带出来，文件等事务提交之后再删。 */
type CoverFiles = Pick<Media, "originalKey" | "cardKey" | "mediumKey" | "thumbKey">;

/**
 * 图片服务器拒绝了这张封面（403 或 418）。
 * 这两个状态码是它防盗链、限流量时给的，不是这张图不存在；多半是下得太多，它开始限制了。
 */
export class CoverRefusedError extends Error {}

const MAX_COVER_REDIRECTS = 5;

function configuredTestOrigins(): string[] {
  return [process.env.DOUBAN_BOOK_ORIGIN, process.env.DOUBAN_MUSIC_ORIGIN]
    .filter((value): value is string => Boolean(value))
    .flatMap((value) => {
      try {
        return [new URL(value).origin];
      } catch {
        return [];
      }
    });
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) return isPrivateIpv4(host);
  if (ipVersion === 6) {
    // 拦回环 ::1、未指定 ::、内网 fc00::/7、链路本地 fe80::/10 与 IPv4 映射地址 ::ffff:*
    return (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      /^fe[89ab]/i.test(host) ||
      host.startsWith("::ffff:")
    );
  }
  // 拦纯整数或八/十六进制伪装 IP（如 2130706433 / 0x7f000001）
  return /^(0x[0-9a-f]+|\d+)$/i.test(host);
}

/** 封面地址安全检查：只放行 http/https 公网主机（测试环境变量显式允许本机回环时除外），防止内网/元数据 SSRF。 */
export function isAllowedCoverUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (configuredTestOrigins().includes(parsed.origin)) return true;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (process.env.ALLOW_LOCAL_COVERS === "1" && (host === "127.0.0.1" || host === "::1")) {
    return true;
  }
  return !isPrivateHost(parsed.hostname);
}

async function readBytesLimited(response: Response, maxBytes: number): Promise<Buffer | null> {
  if (!response.body) {
    const data = Buffer.from(await response.arrayBuffer());
    return data.byteLength <= maxBytes && data.byteLength > 0 ? data : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return total > 0 ? Buffer.concat(chunks, total) : null;
}

/**
 * 下载一张封面。图不存在、打不开、地址不合规或者太大时返回 null，网络错误照常抛出。
 * 手动跟踪跳转并逐跳校验目标主机，且流式计数截断超限响应体（即使服务器不报 Content-Length）。
 * 被图片服务器拒绝时抛出 CoverRefusedError，调用方好停下来，别一张接一张地再去要。
 */
export async function downloadCover(
  url: string,
  { coverReferer, fetchImpl = fetch }: ImportOptions = {},
): Promise<Buffer | null> {
  let current = url;
  const headers = {
    "User-Agent": CATALOG_USER_AGENT,
    ...(coverReferer ? { Referer: coverReferer } : {}),
  };

  for (let hop = 0; hop <= MAX_COVER_REDIRECTS; hop++) {
    if (!isAllowedCoverUrl(current)) return null;
    const response = await fetchImpl(current, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || hop === MAX_COVER_REDIRECTS) return null;
      current = new URL(location, current).toString();
      continue;
    }
    if (response.status === 403 || response.status === 418) {
      throw new CoverRefusedError(`图片服务器拒绝了封面（${response.status}）：${current}`);
    }
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      await response.body?.cancel();
      return null;
    }
    return readBytesLimited(response, MAX_UPLOAD_BYTES);
  }
  return null;
}

/**
 * 把一张下载好的封面存成封面的记录，换掉原来的。
 * 做法和上传接口一样：先生成图片、写文件，最后才写数据库记录。
 * 目录里的封面只留缩略图和中图，不存卡片图和原图（见 src/lib/images/pipeline.ts 的 ProcessOptions）：
 * 来源上的图多半比中图还小，原图占八成空间；卡片图又比中图小不了多少。
 * “原图”“卡片图”两栏都指向中图，取它们的地址照样打得开，只是交出来的是中图。
 */
async function storeCover(
  db: Database,
  editionId: string,
  input: Buffer,
  sourceUrl: string,
): Promise<Media> {
  const image = await processImage(input, { kind: "cover" });
  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all(
    imageFiles(keys, image).map(([key, data]) => storage.put(key, data)),
  );

  const { row, stale } = await db.transaction(async (tx) => {
    // 目录封面不归任何空间，只删公共封面行，防御性避免误删用户空间上传的图片
    const stale = await tx
      .delete(media)
      .where(and(eq(media.editionId, editionId), isNull(media.spaceId)))
      .returning({
        id: media.id,
        originalKey: media.originalKey,
        cardKey: media.cardKey,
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
        originalMime: WEBP.mime,
        cardKey: keys.card,
        mediumKey: keys.medium,
        thumbKey: keys.thumb,
        bytes: image.variants.original.length,
        sourceUrl,
      })
      .returning();
    return { row, stale };
  });
  await removeFiles(storage, stale);
  return row;
}

/** 被换下来的封面的文件。记录删掉之后才轮到它们。 */
async function removeFiles(storage: Storage, rows: CoverFiles[]): Promise<void> {
  // 没有自己文件的那几档，key 和它借用的那一档是同一个文件，按路径去重
  const keys = [
    ...new Set(
      rows.flatMap((row) => [row.originalKey, row.cardKey, row.mediumKey, row.thumbKey]),
    ),
  ];
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`删除旧的封面文件失败：${keys[index]}`, result.reason);
    }
  });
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
 * 来源上的图换了就重新下载（ensureCover 的 replaceChanged）；换图没换成的，原来那张还在。
 * 被图片服务器拒绝的照常抛出（CoverRefusedError），调用方要停下来，别一张接一张地再去要。
 */
export async function ensureCoverSoftly(
  db: Database,
  editionId: string,
  coverUrl: string | null,
  options: ImportOptions,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover" | "coverFailed">> {
  try {
    const cover = await ensureCover(db, editionId, coverUrl, options, true);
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
