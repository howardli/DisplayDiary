// 书的作品层怎么按名下的版本算。只看资料、不连数据库：导入时用（见 store/books.ts 的 importBook），
// 重算时也用（见 scripts/catalog-rebuild.mts），同唱片的 music-albums.ts。

/** 一个书的版本上算作品的作者用得着的几项，都从它存着的原始资料里来。 */
export interface BookEditionAuthor {
  // 豆瓣的条目编号，只用来排先后
  subjectId: string;
  // 条目页上写的作者，页面上没写时是 null
  author: string | null;
  // 评价人数，页面上没有时是 null
  votes: number | null;
}

/**
 * 一本书的作品上记谁当作者：名下评价人数最多的那个版本的作者，同唱片的艺术家（见 music-albums.ts 的 albumWorkOf）。
 * 同一本书的几个版本，作者的写法常常不一样（“[英] 阿加莎·克里斯蒂”和“阿加莎·克里斯蒂”），跟着评价人数最多的那个版本走。
 * 排头那个版本的页面上没写作者的，往后找写了的；一个写了的都没有是 null，作品上原来记着的作者不动。
 * 评价人数一样多时条目编号小的在前，每次算出来都一样。
 */
export function bookAuthorOf(editions: readonly BookEditionAuthor[]): string | null {
  const ordered = [...editions].sort(
    (a, b) => (b.votes ?? 0) - (a.votes ?? 0) || a.subjectId.localeCompare(b.subjectId),
  );
  return ordered.find((edition) => edition.author)?.author ?? null;
}
