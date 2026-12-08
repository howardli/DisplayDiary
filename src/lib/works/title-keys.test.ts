import { describe, expect, it } from "vitest";
import { samePerson, titleKey } from "./title-keys.ts";

// 书的作者、唱片的表演者是不是同一个人。找自己录的可能就是已经有的哪一样、并过去时认亲都按它比（见 same-thing.ts）。
describe("两个署名是不是同一个人", () => {
  it("只差国别标记、括号里的说明、大小写、重音符号、标点空白的，算同一个人", () => {
    expect(samePerson("[英] 阿加莎·克里斯蒂", "阿加莎·克里斯蒂")).toBe(true);
    expect(samePerson("[挪] 乔斯坦·贾德", "[挪威] 乔斯坦·贾德")).toBe(true);
    expect(samePerson("(法)儒勒﹒凡尔纳", "儒勒·凡尔纳")).toBe(true);
    expect(samePerson("何兆武（口述）、文靖", "何兆武、文靖")).toBe(true);
    expect(samePerson("André Gide", "Andre Gide")).toBe(true);
  });

  it("一边只有英文名，另一边英文名和中文名都写了：英文名一样就是同一个人", () => {
    expect(samePerson("Atul Gawande", "[美] 阿图·葛文德（Atul Gawande）")).toBe(true);
    expect(samePerson("George Orwell", "乔治•奥威尔 (George Orwell)")).toBe(true);
    expect(samePerson("Taylor Swift", "Taylor Swift 泰勒·斯威夫特")).toBe(true);
    // 英文名换了一个就不是
    expect(samePerson("George Orwell", "乔治•奥威尔 (Eric Blair)")).toBe(false);
  });

  it("一边只有中文名，另一边两个都有：中文名一样就是同一个人", () => {
    expect(samePerson("阿加莎·克里斯蒂", "阿加莎·克里斯蒂 (Agatha Christie)")).toBe(true);
    expect(samePerson("五月天", "五月天 Mayday")).toBe(true);
    expect(samePerson("八三夭", "八三夭 831")).toBe(true);
    // 中文名不一样的不是
    expect(samePerson("周杰伦", "周杰倫 (Jay Chou)")).toBe(false);
  });

  it("一边的名字是另一边的开头，后面多带了译名、乐团名或者合作者的，算同一个人", () => {
    expect(samePerson("班得瑞", "班得瑞乐团")).toBe(true);
    expect(samePerson("五条人", "五条人 / 朱芳琼 / 梁帆 / 海丰猪威小组")).toBe(true);
    expect(samePerson("[美] E.B.怀特", "[美] E.B.怀特、[美国] 埃尔温·布鲁克斯·怀特")).toBe(true);
    // 加在后面的才算：名字前面带了个姓的（陀思妥耶夫斯基 / 费奥多尔·陀思妥耶夫斯基）不敢当成一个人
    expect(samePerson("[俄] 陀思妥耶夫斯基", "[俄] 费奥多尔·陀思妥耶夫斯基")).toBe(false);
  });

  it("英文名只剩缩写的不拿来单独比：不同的人缩写一样的太多", () => {
    expect(samePerson("J.K. 罗琳", "J.K. 史密斯")).toBe(false);
    // 所以只有英文名的和“缩写加中文名”的现在是两个人
    expect(samePerson("J.K. Rowling", "[英] J. K. 罗琳")).toBe(false);
  });

  it("一个只有中文、一个只有英文名的认不出来；没署名的永远不算", () => {
    expect(samePerson("阿加莎·克里斯蒂", "Agatha Christie")).toBe(false);
    expect(samePerson(null, null)).toBe(false);
    expect(samePerson("", "鲁迅")).toBe(false);
    // 只有一个国别标记，等于没署名
    expect(samePerson("[美]", "鲁迅")).toBe(false);
  });

  it("几个人合著的当一个整体比，先后换了的算两个", () => {
    expect(samePerson("哈珀·李、张三", "哈珀·李、张三")).toBe(true);
    expect(samePerson("哈珀·李、张三", "张三、哈珀·李")).toBe(false);
    // 名单短了一截、剩下的排在前的，算同一个人（和“五条人”那条一样）
    expect(samePerson("哈珀·李、张三", "哈珀·李")).toBe(true);
  });
});

describe("游戏标题的长相", () => {
  it("罗马数字和阿拉伯数字算同一个，单个字母的不算", () => {
    expect(titleKey("Final Fantasy VII")).toBe(titleKey("Final Fantasy 7"));
    expect(titleKey("Mega Man X")).not.toBe(titleKey("Mega Man 10"));
  });
});
