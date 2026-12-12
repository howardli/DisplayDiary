import { describe, expect, it } from "vitest";
import { parseEntry, parsePhotoIds, photoParam, withSaved } from "./flow.ts";

const ID = "0f1e2d3c-4b5a-4968-8777-66554433aabb";
const ID2 = "0f1e2d3c-4b5a-4968-8777-66554433aacc";

describe("从哪个入口进到表单", () => {
  it("只认三个名字，别的（没给、写错、给了几个）都当手动填写", () => {
    expect(parseEntry("photo")).toBe("photo");
    expect(parseEntry("search")).toBe("search");
    expect(parseEntry("manual")).toBe("manual");
    expect(parseEntry("scan")).toBe("manual");
    expect(parseEntry(undefined)).toBe("manual");
    expect(parseEntry(["photo", "search"])).toBe("manual");
  });
});

describe("“保存并再来一个”回去的地址", () => {
  it("带上刚存好的那一件和它的标题，原来带着的参数留着", () => {
    expect(withSaved(`/add?box=${ID}`, ID2, "三体")).toBe(`/add?box=${ID}&saved=${ID2}&savedTitle=%E4%B8%89%E4%BD%93`);
  });

  it("保存时系统替人做了什么的话也带上，那边提示里多一句；换了名字就替换掉", () => {
    const url = withSaved(`/items/new?box=${ID}&saved=old`, ID2, "三体", "same-thing");
    expect(url).toBe(`/items/new?box=${ID}&saved=${ID2}&savedTitle=%E4%B8%89%E4%BD%93&savedNote=same-thing`);
  });
});

describe("网址上的照片编号", () => {
  it("一串用逗号分开的 uuid：不是 uuid 的不要，最多 50 个，没给就是没有", () => {
    expect(parsePhotoIds(`${ID},${ID2}`)).toEqual([ID, ID2]);
    expect(parsePhotoIds(`${ID},not-a-id,`)).toEqual([ID]);
    // 36 个横线不是合法 UUID，会被挡掉
    expect(parsePhotoIds("-".repeat(36))).toEqual([]);
    expect(parsePhotoIds([`${ID},${ID2}`, ID])).toEqual([ID, ID2]);
    expect(parsePhotoIds(undefined)).toEqual([]);
    expect(parsePhotoIds("")).toEqual([]);
    const many = Array.from({ length: 60 }, (_, index) => `0f1e2d3c-4b5a-4968-8777-66554433aa${String(index % 100).padStart(2, "0")}`);
    expect(parsePhotoIds(many.join(","))).toHaveLength(50);
  });

  it("拼回网址参数：一张都没有时返回 undefined，不往网址上写", () => {
    expect(photoParam([ID, ID2])).toBe(`${ID},${ID2}`);
    expect(photoParam([])).toBeUndefined();
  });
});
