import { describe, expect, it } from "vitest";
import { parseSaveNote, saveNoteText } from "./save-note.ts";

describe("保存时系统替人做了什么", () => {
  it("网址上只认这两个词；没给、给重了、不认识的都不算", () => {
    expect(parseSaveNote("adopted")).toBe("adopted");
    expect(parseSaveNote("reused")).toBe("reused");
    expect(parseSaveNote(undefined)).toBeUndefined();
    expect(parseSaveNote(["adopted"])).toBeUndefined();
    expect(parseSaveNote("deleted")).toBeUndefined();
  });

  it("每一句都说清做了什么、没有另录一个", () => {
    expect(saveNoteText("adopted")).toContain("归到了它下面，没有另录一个");
    expect(saveNoteText("reused")).toContain("用的是它，没有另建一个");
  });
});
