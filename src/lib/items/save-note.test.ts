import { describe, expect, it } from "vitest";
import { parseSaveNote, saveNoteText } from "./save-note.ts";

describe("保存时系统替人做了什么", () => {
  it("网址上只认这一个词；没给、给重了、不认识的都不算", () => {
    expect(parseSaveNote("reused")).toBe("reused");
    expect(parseSaveNote(undefined)).toBeUndefined();
    expect(parseSaveNote(["reused"])).toBeUndefined();
    expect(parseSaveNote("deleted")).toBeUndefined();
    // 保存时不再认亲，这一句跟着没了
    expect(parseSaveNote("adopted")).toBeUndefined();
  });

  it("说清做了什么、没有另建一个", () => {
    expect(saveNoteText("reused")).toContain("用的是它，没有另建一个");
  });
});
