import { describe, expect, it } from "vitest";
import { BOX_ID, UNASSIGNED_ID, addHref, boxHref, newItemsHref } from "./links.ts";

const ID = "0f1e2d3c-4b5a-4968-8777-66554433aabb";

describe("盒子的页面地址", () => {
  it("每个盒子一个地址；没放进任何盒子的那格用固定的名字", () => {
    expect(boxHref(ID)).toBe(`/boxes/${ID}`);
    expect(boxHref(null)).toBe(`/boxes/${UNASSIGNED_ID}`);
  });

  it("盒子的编号都是 uuid 的样子，别的样子不用去查", () => {
    expect(BOX_ID.test(ID)).toBe(true);
    expect(BOX_ID.test(ID.toUpperCase())).toBe(true);
    expect(BOX_ID.test(UNASSIGNED_ID)).toBe(false);
    expect(BOX_ID.test("123")).toBe(false);
  });
});

describe("在盒子里录入的地址", () => {
  it("添加页和表单的网址上都带着盒子；照片、关键词这些原样接在后面", () => {
    expect(addHref(ID)).toBe(`/add?box=${ID}`);
    expect(newItemsHref(ID, { entry: "photo", photos: "a,b" })).toBe(`/items/new?entry=photo&photos=a%2Cb&box=${ID}`);
    expect(addHref(ID, { q: "三体" })).toBe(`/add?q=%E4%B8%89%E4%BD%93&box=${ID}`);
  });
});
