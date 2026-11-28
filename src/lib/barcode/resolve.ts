// 扫到一个条码之后找它对应的东西。只能在服务器端使用。
//
// 由近到远，哪一步对上就停：
//   1. 公共目录：导入过的书都带着 ISBN 的外部编号；
//   2. 自己录过的：版本的 ISBN、条码、JAN 条码，自由添加的藏品记着的“条码”；
//   3. 是 ISBN、前面都没有：去豆瓣找，找到就导入公共目录；
//   4. 都没有就是没查到，条码记在藏品上，资料手动填。
import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { editions, externalIds, items } from "@/db/schema";
import { lookupBookByIsbn } from "@/lib/catalog/douban-isbn";
import { CODE_ROW_NAME, codeAliases, parseCode, type ParsedCode } from "./codes";import { doubanLiveAvailable, noteBlocked, oneAtATime } from "./live";

export type ResolveResult =
  // 对上了一个现成的版本。source 说的是它从哪儿来的。coverMissing：书进了目录，只是封面没下到
  | { status: "edition"; editionId: string; source: "catalog" | "own" | "douban"; coverMissing: boolean }
  // 这个条码记在一件自由添加的藏品上
  | { status: "item"; itemId: string; title: string }
  // 没查到。looked 说的是有没有去问过豆瓣：没问可能是因为它不是 ISBN，或者刚才被拦过
  | { status: "not_found"; looked: boolean }
  // 豆瓣拒绝了请求。message 是一句说明
  | { status: "blocked"; message: string }
  // 校验位对不上，多半是扫错了
  | { status: "invalid" };

export interface Resolved {
  parsed: ParsedCode;
  result: ResolveResult;
}

// 存着的条码可能带着连字符，比的时候两边的分隔符都去掉
const storedCode = (key: string) =>
  sql`upper(regexp_replace(${editions.attributes} ->> ${key}, '[^0-9A-Za-z]', '', 'g'))`;

/** 自由添加的藏品记条码的那一行，按 jsonb 的“包含”来找。 */
const hasCodeRow = (code: string) =>
  sql`${items.attributes} @> ${JSON.stringify({ custom: [{ name: CODE_ROW_NAME, value: code }] })}::jsonb`;

export async function resolveBarcode(spaceId: string, raw: string): Promise<Resolved> {
  const parsed = parseCode(raw);
  if (!parsed.valid) return { parsed, result: { status: "invalid" } };
  const aliases = codeAliases(parsed);

  // ---------- 1. 公共目录 ----------
  const [catalog] = await db
    .select({ editionId: externalIds.editionId })
    .from(externalIds)
    .where(and(eq(externalIds.source, "isbn"), inArray(externalIds.externalId, aliases)))
    .limit(1);
  if (catalog?.editionId) {
    // 导入脚本导进来的都在公共目录里，但以防万一还是看一眼归属
    const [edition] = await db
      .select({ ownerId: editions.ownerSpaceId })
      .from(editions)
      .where(eq(editions.id, catalog.editionId))
      .limit(1);
    return {
      parsed,
      result: {
        status: "edition",
        editionId: catalog.editionId,
        source: edition?.ownerId ? "own" : "catalog",
        coverMissing: false,
      },
    };
  }

  // ---------- 2. 自己录过的 ----------
  const [own] = await db
    .select({ editionId: editions.id })
    .from(editions)
    .where(
      and(
        eq(editions.ownerSpaceId, spaceId),
        or(
          inArray(storedCode("isbn"), aliases),
          inArray(storedCode("barcode"), aliases),
          inArray(storedCode("jan"), aliases),
        ),
      ),
    )
    .limit(1);
  if (own) {
    return { parsed, result: { status: "edition", editionId: own.editionId, source: "own", coverMissing: false } };
  }

  const [free] = await db
    .select({ id: items.id, title: items.title })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), or(...aliases.map(hasCodeRow))))
    .limit(1);
  if (free) return { parsed, result: { status: "item", itemId: free.id, title: free.title } };

  // ---------- 3. 豆瓣 ----------
  let looked = false;
  if (parsed.isbn && doubanLiveAvailable()) {
    looked = true;
    const lookup = await oneAtATime(() =>
      lookupBookByIsbn(db, parsed.isbn!, { coverReferer: "https://book.douban.com/" }),
    );
    if (lookup.status === "found") {
      return {
        parsed,
        result: {
          status: "edition",
          editionId: lookup.outcome.editionId!,
          source: "douban",
          coverMissing: lookup.coverMissing,
        },
      };
    }
    if (lookup.status === "blocked") {
      noteBlocked();
      return { parsed, result: { status: "blocked", message: lookup.message } };
    }
  }

  // ---------- 4. 没查到 ----------
  return { parsed, result: { status: "not_found", looked } };
}
