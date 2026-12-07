import { describe, expect, it } from "vitest";
import { sameData } from "./lookup.ts";

describe("两份资料是不是一模一样", () => {
  it("数据库存过一遍后键的先后会变，这不算不一样", () => {
    expect(
      sameData(
      { format: "physical", platform: ["switch"], region: "jp", releaseDate: "2017-03-03" },
      { region: "jp", format: "physical", releaseDate: "2017-03-03", platform: ["switch"] },
      ),
    ).toBe(true);
  });

  it("嵌套的也算，null、数字、真假值都比", () => {
    expect(
      sameData(
        { raw: { tags: ["a", "b"], nested: { x: 1, y: null, z: true } } },
        { raw: { nested: { z: true, y: null, x: 1 }, tags: ["a", "b"] } },
      ),
    ).toBe(true);
  });

  it("值变了、数组里少一项或者换了先后、多了一个键，都算变了", () => {
    expect(sameData({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameData({ a: [1, 2] }, { a: [1] })).toBe(false);
    expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: null })).toBe(false);
  });

  it("值是 undefined 的键存不进数据库，和没有这个键是一样的；null 却是真的存着", () => {
    expect(
      sameData(
        { format: "physical", platform: ["switch"], region: undefined, storeId: undefined },
        { format: "physical", platform: ["switch"] },
      ),
    ).toBe(true);
    expect(sameData({ region: null }, {})).toBe(false);
  });
});
