import { rm } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { E2E_DATA_DIR, E2E_DATABASE_URL, E2E_EMAIL, E2E_MAIL_DIR } from "../playwright.config";

/**
 * 把测试库清空：藏品、盒子、自己建的类别和模板、自己录的作品和版本，
 * 还有在自带的模板上加的字段，以及它们的图片文件；另外有用例里注册的账号、限流的计数和发出去的邮件。
 * 测试用的那个账号留着（global-setup 建的，见 seed-test-account.ts）。
 *
 * 每次运行之前清一次（global-setup.ts）。有的测试文件要从“一件藏品、一个盒子都没有”开始
 * （boxes.spec.ts 里开头那几条），中途也清一次：清完之后后面的人什么都得重新建，
 * 所以只在一个文件的开头和结尾用，别在两条用例中间用。
 *
 * 各个用例只清自己建的东西，别的用例留下的会越积越多。
 *
 * 公共目录留着。导入脚本认得出导过的条目，不会重复导，封面也还在。
 */
export async function wipeTestSpace(): Promise<void> {
  const sql = postgres(E2E_DATABASE_URL, { max: 1 });
  try {
    await sql`begin`;
    // 自己上传的图片都记着空间。公共目录里的封面不记，所以不会被动到。
    // 先把文件的钥匙记下来：记录删掉之后就不知道该删哪些文件了
    const files = await sql`
      select original_key, card_key, medium_key, thumb_key from media where space_id is not null`;

    // 藏品的照片、标签，版本跟着作品，都设了级联删除
    await sql`delete from items`;
    await sql`delete from areas`;
    await sql`delete from category_preferences`;
    await sql`delete from categories where owner_space_id is not null`;
    await sql`delete from works where owner_space_id is not null`;
    // 自己建的模板；还有这个空间往上加的字段（自带的模板上也加得了）
    await sql`delete from templates where owner_space_id is not null`;
    await sql`delete from template_fields`;
    await sql`delete from tags`;
    // 传上来了却没保存的图片
    await sql`delete from media where space_id is not null`;
    // 用例里注册的账号都删掉，它们的会话、邮件里的令牌、成员关系跟着级联删除；
    // 只留 global-setup 建好的那一个（见 seed-test-account.ts）
    await sql`delete from users where email <> ${E2E_EMAIL}`;
    // 空间也全删：它跟着人走，下次有人进来会重新建自己的那一个（见 src/lib/spaces/mutations.ts）。
    // 空间自己的东西上面已经删干净了，这里去掉的只是空壳
    await sql`delete from spaces`;
    // 限流的计数也清掉，别让上一次的“试得太频繁”留到这一次
    await sql`delete from throttles`;
    await sql`commit`;

    // 上一次发出的邮件也清掉，用例要读的是这一次发出的
    await rm(E2E_MAIL_DIR, { recursive: true, force: true });

    const root = path.resolve(E2E_DATA_DIR);
    const results = await Promise.allSettled(
      files
        .flatMap((file) => [file.original_key, file.card_key, file.medium_key, file.thumb_key])
        .map((key) =>
        rm(path.join(root, key), { force: true }),
      ),
    );
    const failed = results.filter((result) => result.status === "rejected");
    if (failed.length > 0) console.warn(`有 ${failed.length} 个测试图片文件没有删掉`);
  } catch (error) {
    await sql`rollback`.catch(() => {});
    throw error;
  } finally {
    await sql.end({ timeout: 2 });
  }
}
