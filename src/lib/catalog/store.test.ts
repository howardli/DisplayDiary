import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "../images/config.ts";
import { CATALOG_USER_AGENT } from "./user-agent.ts";
import { CoverRefusedError, downloadCover, sameData } from "./store.ts";

// 伪造的图片服务器：按状态码应答，顺便记下收到几次请求、带了什么请求头。
function fakeServer(status: number, body = new Uint8Array([1, 2, 3]).buffer) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    return new Response(status === 204 ? null : body, { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe("下载封面", () => {
  it("正常时原样交出图片，带上如实的身份和来源页面", async () => {
    const server = fakeServer(200);

    const data = await downloadCover("https://img.example.com/a.jpg", {
      coverReferer: "https://book.douban.com/",
      fetchImpl: server.fetchImpl,
    });

    expect([...(data ?? [])]).toEqual([1, 2, 3]);
    expect(server.calls[0].headers).toMatchObject({
      "User-Agent": CATALOG_USER_AGENT,
      Referer: "https://book.douban.com/",
    });
  });

  it("图不存在（404）就是没有封面，不算被拒", async () => {
    expect(
      await downloadCover("https://img.example.com/none.jpg", {
        fetchImpl: fakeServer(404).fetchImpl,
      }),
    ).toBeNull();
  });

  it("图片服务器拒绝（403、418）时抛出 CoverRefusedError，调用方好停下来", async () => {
    for (const status of [403, 418]) {
      await expect(
        downloadCover("https://img.example.com/a.jpg", {
          fetchImpl: fakeServer(status).fetchImpl,
        }),
      ).rejects.toBeInstanceOf(CoverRefusedError);
    }
  });

  it("空文件不算封面", async () => {
    expect(
      await downloadCover("https://img.example.com/a.jpg", {
        fetchImpl: fakeServer(200, new ArrayBuffer(0)).fetchImpl,
      }),
    ).toBeNull();
  });

  it("服务器一报大小就超过上限的，内容都不下，当没有封面", async () => {
    // 图是一边下一边给的：只有真去读内容时才会来要（highWaterMark 为 0，建出来时不预读）
    let pulled = false;
    const fetchImpl = (async () =>
      new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              pulled = true;
              controller.enqueue(new Uint8Array(1024));
            },
          },
          { highWaterMark: 0 },
        ),
        { status: 200, headers: { "content-length": String(MAX_UPLOAD_BYTES + 1) } },
      )) as unknown as typeof fetch;

    expect(await downloadCover("https://img.example.com/huge.jpg", { fetchImpl })).toBeNull();
    expect(pulled).toBe(false);
  });
});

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
