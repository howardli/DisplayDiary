// 几处共用的一段写入：作品的标题变了，或者版本挪到了别的作品下，藏品的展示标题跟着换。
// 导入时（store/editions.ts、store/music.ts）、收录时认亲（adopt.ts 的 moveWork）、重算时并作品（scripts/catalog-rebuild.mts）都用它。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { sql } from "drizzle-orm";
import type { Tx } from "../../../db/types.ts";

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
