// 分享模块交给别处用的类型。只有类型，服务器上的代码和浏览器里的代码都能加载。

/**
 * 一个开着的分享，按令牌找出来的（见 queries.ts 的 findShare）：是哪一件藏品，连同它挂在哪个版本、哪个作品下。
 * 公开页按它去读藏品的资料；图片接口按它认这张图给不给（见 model.ts 的 sharedImageAllowed）。
 */
export interface Share {
  itemId: string;
  // 主人的空间。藏品所在类别用的模板、自己填的版本都要按它来认
  spaceId: string;
  editionId: string | null;
  // 藏品挂的作品。没有版本的藏品（自由添加的）是 null
  workId: string | null;
}

/** 图片接口认分享令牌时要看的图片记录上的那几列（见 src/lib/media/queries.ts 的 getMediaRow）。 */
export interface SharedImage {
  // 这张图是哪件藏品的照片；挂在版本上的封面是 null
  itemId: string | null;
  // 这张图是哪个版本的封面；照片是 null
  editionId: string | null;
  // 那个版本挂在哪个作品下、归哪个空间。不是版本的封面时都是 null；公共目录里的版本不归任何空间，那一列是 null
  editionWorkId: string | null;
  editionOwnerId: string | null;
}
