// 把外部资料写进公共目录的几种做法（见同目录的 editions.ts、subjects.ts，还有用它的 books.ts、music.ts）共用的事：导入的结果和选项。
// 这里只有类型。

/** 封面挂在版本上：封面是某一次发行的图，是版本层的资料，作品自己不存封面。 */

export interface ImportOutcome {
  workId: string;
  // 导进来的版本
  editionId: string;
  coverMediaId: string | null;
  // false 表示之前导过，这次只是补了缺的封面，或者什么都没动
  created: boolean;
  // true 表示这张封面是这次才下载的
  coverAdded: boolean;
  // 这张封面是换掉原来那张的。只有 importEdition 会换封面，别的导入没给就是没有
  replacedCover?: boolean;
  // 这一条这次有没有东西变了。三个导入都做“没变就不动”，资料一模一样时是 false；封面看 coverAdded
  // （importEdition 是连封面一起比的，换了封面也算变了）
  changed?: boolean;
  // 这个版本这次挪到了另一个作品下。只有 importEdition 会挪，别的导入没给就是没有
  moved?: boolean;
  // 封面没弄成的原因：没下到（断线、超时），或者下到了却认不出这张图。null 是没这回事。
  // 资料照样写进去了，封面留着以后补：版本留在目录里、界面上显示无图，不算导入出错。
  // 只有 importEdition 这么做，别的导入封面出错照常抛出
  coverFailed?: string | null;
}

export interface ImportOptions {
  // 只写资料，不动封面
  skipCover?: boolean;
  // 下载封面时要带的 Referer，豆瓣的图不带它会拒绝
  coverReferer?: string;
  fetchImpl?: typeof fetch;
}
