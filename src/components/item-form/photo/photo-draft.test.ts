import { afterEach, describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/lib/images/config";
import { createDraft } from "./photo-draft";

// node 里没有这个（浏览器才有）：给一个假的，记下它被调了几次
const url = URL as unknown as { createObjectURL?: (file: File) => string };
const realCreateObjectURL = url.createObjectURL;
afterEach(() => {
  url.createObjectURL = realCreateObjectURL;
});

describe("刚选进表单的一张图", () => {
  it("太大了直接标成出错，不去生成预览地址", () => {
    let calls = 0;
    url.createObjectURL = () => {
      calls += 1;
      return "blob:never";
    };
    const file = new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "too-big.jpg");
    const draft = createDraft(file);
    expect(draft).toMatchObject({ name: "too-big.jpg", previewUrl: "", status: "error", error: "超过 25MB" });
    expect(draft.mediaId).toBeUndefined();
    expect(calls).toBe(0);
  });

  it("大小没超的先是上传中，用本地地址预览，服务器给了编号之前没有编号", () => {
    url.createObjectURL = () => "blob:preview";
    const draft = createDraft(new File(["abc"], "cover.jpg"));
    expect(draft).toMatchObject({ name: "cover.jpg", previewUrl: "blob:preview", status: "uploading" });
    expect(draft.mediaId).toBeUndefined();
    expect(draft.error).toBeUndefined();
  });

  it("两张图的编号不一样，每张都有自己的预览地址", () => {
    let n = 0;
    url.createObjectURL = () => `blob:${++n}`;
    const first = createDraft(new File(["a"], "a.jpg"));
    const second = createDraft(new File(["b"], "b.jpg"));
    expect(first.key).not.toBe(second.key);
    expect([first.previewUrl, second.previewUrl]).toEqual(["blob:1", "blob:2"]);
  });
});
