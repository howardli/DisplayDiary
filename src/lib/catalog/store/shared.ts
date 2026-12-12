// 目录批量写入和几处共用的 SQL 小工具：作品改名同步藏品标题、分批写入（BATCH_SIZE）。
// 导入时（store/editions.ts、store/subjects.ts）、刷热度（store/state.ts）和重算/别名脚本都用它。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { sql } from "drizzle-orm";
import type { Tx } from "../../../db/types.ts";

/** 一条批量更新 SQL 里每批最多放多少行，避免参数或 payload 过大。 */
export const BATCH_SIZE = 5000;

/** 把数组按 size 切块逐批执行异步操作，批量 SQL 写入共用。 */
export async function forEachBatch<T>(
  rows: readonly T[],
  run: (batch: readonly T[]) => Promise<void>,
  size = BATCH_SIZE,
): Promise<void> {
  for (let start = 0; start < rows.length; start += size) {
    await run(rows.slice(start, start + size));
  }
}

/**
 * 作品的标题变了、或者版本挪到了别的作品下：藏品指着的是版本，它的展示标题等于作品标题，跟着换成这个作品现在的标题。
 * 还挂在别的作品下的版本不归这个作品管，不动。
 */
export async function retitleItems(tx: Tx, workId: string, title: string): Promise<void> {
  await tx.execute(
    sql`update items set title = ${title}
        where title <> ${title}
          and edition_id in (select id from editions where work_id = ${workId})`,
  );
}
