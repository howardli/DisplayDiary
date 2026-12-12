// 豆瓣读书和音乐条目页共用的基础解析：从地址里取条目编号、处理封面地址与大小比对、拆 #info 里的各行。
// 拆成独立文件让 music.ts 和 book-lists.ts 不用再反向依赖 book.ts。
import * as cheerio from "cheerio";
import { squash } from "../../core/text.ts";

/** 条目地址里的编号，不是条目地址时返回 null。 */
export function subjectIdFromUrl(url: string | null | undefined): string | null {
  return /\/subject\/(\d+)/.exec(url ?? "")?.[1] ?? null;
}

/** 条目地址里的编号。豆瓣的跳转链接里地址是编码过的，先解开再找。 */
export function subjectIdFromAnyUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const direct = subjectIdFromUrl(url);
  if (direct) return direct;
  try {
    return subjectIdFromUrl(decodeURIComponent(url));
  } catch {
    return null;
  }
}

/** 封面地址里的尺寸换成大图。别的网站的地址原样返回。 */
export function toLargeCover(url: string | null): string | null {
  return url?.replace(/\/view\/subject\/[^/]+\//, "/view/subject/l/") ?? null;
}

/** 豆瓣封面地址里写着的尺寸代号（s、m、l）。不是这种地址时是 null。 */
export const coverSize = (url: string): string | null =>
  /\/view\/subject\/([a-z])\//.exec(url)?.[1] ?? null;

/** 豆瓣封面地址里的文件名。比两张封面是不是同一个文件时只看文件名和尺寸，不看是哪台图片服务器。 */
export const coverFile = (url: string): string | null =>
  /\/view\/subject\/[a-z]\/[^/]+\/([^/?]+)/.exec(url)?.[1] ?? null;

/**
 * 挑这次导入用的封面地址：库里已经有了、和条目页上的是同一个文件且尺寸一样的，
 * 照旧用库里记着的地址（那张封面不动）；否则用条目页上的地址，重新下一张换掉。
 */
export function preferDoubanCover(
  storedUrl: string | null | undefined,
  subjectCover: string | null,
): string | null {
  if (
    storedUrl &&
    subjectCover &&
    coverFile(storedUrl) !== null &&
    coverFile(storedUrl) === coverFile(subjectCover) &&
    coverSize(storedUrl) === coverSize(subjectCover)
  ) {
    return storedUrl;
  }
  return subjectCover;
}

/**
 * 条目页 #info 里的一行行。一项可能占好几行（三位作者各占一行），写法又有“作者: 张三”和“出版社: 某社”两种，
 * 标签有的在里面带着冒号：所以先把换行换成记号再取文字，一项里的多个作者不会被源码里的换行拆开。
 * 读书和唱片的条目页都是这个结构。
 */
const BREAK_MARK = String.fromCharCode(0xe000);

export function infoLines(html: string): string[] {
  return cheerio
    .load(html.replace(/<br\s*\/?>/gi, BREAK_MARK))("body")
    .text()
    .split(BREAK_MARK)
    .map(squash)
    .filter(Boolean);
}
