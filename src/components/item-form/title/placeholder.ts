// 标题输入框里的占位提示：说清这儿能打什么，手机上一行放得下。
// 书籍、唱片、游戏按各自能搜的字段写；自己建的模板有作品层文本字段时带上第一个（后端 basicMatch 也会搜它）。
import { onDouban } from "@/lib/catalog/douban/link";
import type { TemplateDef } from "@/lib/templates/definition";

export function placeholderFor(template: TemplateDef | undefined, hasEditions: boolean): string {
  if (!hasEditions) return "给它起个名字";
  if (!template) return "名字、作者、ISBN，或者贴一条豆瓣链接";
  if (template.id === "book") return "书名、作者、ISBN，或贴豆瓣链接";
  if (onDouban(template.id)) return "名字或艺术家，或贴豆瓣链接";
  if (template.id === "game") return "名字或开发商";
  const firstText = template.work.find((field) => field.kind === "text");
  return firstText ? `名字或${firstText.label}` : "名字，录过的可直接选";
}
