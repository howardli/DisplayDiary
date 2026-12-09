// 端到端测试用的公共目录里的东西。
//
// 书、唱片、游戏先从公共目录里找（见 src/components/item-form/form-layout.ts 的 pickFirst），所以好些用例要从目录里选：
// 要的书、唱片、游戏先走真实的导入脚本进公共目录（--file 读一份准备好的 JSON），连的是测试数据库，不碰开发数据。
// 公共目录每次运行前不清（见 wipe-test-space.ts），所以名字里要带着这次运行的时间，不和上次的混在一起。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { escapeRegExp, runScript } from "./helpers";

/**
 * 走真实的导入脚本往公共目录里导一批。script 是 books、music、games 之一，rows 是脚本 --file 读的 JSON 里的一行一个
 * （见下面的 catalogBook、catalogAlbum、catalogGame），flags 是别的参数，names 是 games 按名单导时用的名单（一行一个）。
 * 交回它打印的话。
 */
export async function importCatalog(
  script: "books" | "music" | "games",
  rows: unknown[],
  flags: string[] = [],
  names?: string[],
): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), `display-diary-catalog-${script}-`));
  try {
    const file = path.join(dir, `${script}.json`);
    await writeFile(file, JSON.stringify(rows));
    // games 按名单导时，名单是另一个文件，一个名字一行
    const list = names && path.join(dir, "names.txt");
    if (names && list) await writeFile(list, names.join("\n"));
    return await runScript(`scripts/catalog-${script}.mts`, [
      "--file",
      file,
      ...flags,
      ...(list ? ["--names", list] : []),
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** 目录里的一本书。extra 是别的资料：publisher、publishDate、isbn、binding、coverUrl、votes。 */
export const catalogBook = (
  subjectId: string,
  title: string,
  author: string,
  extra: Record<string, unknown> = {},
) => ({ subjectId, title, author, ...extra });

/** 目录里的一张唱片。extra 是别的资料：descriptors、releaseDate、label、coverUrl、rating、votes。 */
export const catalogAlbum = (
  subjectId: string,
  title: string,
  artist: string,
  extra: Record<string, unknown> = {},
) => ({ subjectId, title, artist, ...extra });

/** 目录里的一款游戏在一个平台上的条目。platform 是 LaunchBox 里平台的全名，extra 是别的资料：releaseDate、developer、publisher、covers。 */
export const catalogGame = (
  databaseId: string,
  name: string,
  platform: string,
  extra: Record<string, unknown> = {},
) => ({ databaseId, name, platform, ...extra });

/** 在录入表单里从目录里选一样：把名字填进标题，点联想里它那一行。它只有一个版本，点了直接选中，不用再挑。 */
export async function pickFromCatalog(page: Page, title: string) {
  await page.getByLabel("标题", { exact: true }).fill(title);
  await page.getByRole("option", { name: new RegExp(`^${escapeRegExp(title)} `) }).click();
}
