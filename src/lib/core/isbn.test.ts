import { describe, expect, it } from "vitest";
import { ISBN_SOURCE, normalizeIsbn } from "./isbn.ts";

// 录入时打进搜索框的一串字也按它认是不是 ISBN（见 items/queries/lookup.ts），所以前后带着别的字、带着分隔符的都要认得出来
describe("ISBN 的认法", () => {
  it("只留下数字和末位的 X", () => {
    expect(normalizeIsbn("978-7-0200-9669-5")).toBe("9787020096695");
    expect(normalizeIsbn(" 7-5366-9293-5 ")).toBe("7536692935");
    expect(normalizeIsbn("0-19-852663-6")).toBe("0198526636");
    expect(normalizeIsbn("不详")).toBeNull();
    expect(normalizeIsbn(null)).toBeNull();
  });

  it("末位的 X 不分大小写；13 位的必须以 978、979 开头；别的位数都不算", () => {
    expect(normalizeIsbn("0-19-852663-x")).toBe("019852663X");
    expect(normalizeIsbn("9791234567896")).toBe("9791234567896");
    expect(normalizeIsbn("9771234567896")).toBeNull();
    expect(normalizeIsbn("978753669293")).toBeNull();
    expect(normalizeIsbn("97875366929301")).toBeNull();
    expect(normalizeIsbn("")).toBeNull();
  });

  it("打进搜索框的文字前后带着说明、中间带着空格的也算：说明只是给人看的", () => {
    expect(normalizeIsbn("ISBN 978 7 5366 9293 0")).toBe("9787536692930");
    expect(normalizeIsbn("isbn：978-7-5366-9293-0")).toBe("9787536692930");
  });

  it("外部编号里记 ISBN 用的来源名", () => {
    expect(ISBN_SOURCE).toBe("isbn");
  });
});
