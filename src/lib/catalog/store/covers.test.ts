import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "../../images/config.ts";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { CoverRefusedError, downloadCover, isAllowedCoverUrl } from "./covers.ts";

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

  it("分块响应不报 Content-Length 但实际超过上限时，流式读到超限立刻中止并返回 null", async () => {
    let chunks = 0;
    const chunk = new Uint8Array(1024 * 1024); // 1 MB
    const fetchImpl = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            chunks += 1;
            controller.enqueue(chunk);
          },
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    expect(await downloadCover("https://img.example.com/stream.jpg", { fetchImpl })).toBeNull();
    // 25 MB 上限，读到第 26 块即取消，不会无限读下去
    expect(chunks).toBeLessThanOrEqual(27);
  });

  it("拒绝内网、回环、元数据地址以及指向内网的重定向，防止 SSRF", async () => {
    expect(isAllowedCoverUrl("https://img9.doubanio.com/view/subject/l/public/s1.jpg")).toBe(true);
    for (const bad of [
      "http://127.0.0.1/secret",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/a.jpg",
      "http://192.168.1.1/a.jpg",
      "http://[::1]/a.jpg",
      "http://localhost/a.jpg",
      "file:///etc/passwd",
    ]) {
      expect(isAllowedCoverUrl(bad), bad).toBe(false);
    }

    const called: string[] = [];
    const fetchImpl = (async (url: string) => {
      called.push(url);
      return new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      });
    }) as unknown as typeof fetch;

    expect(await downloadCover("https://img.example.com/redirect.jpg", { fetchImpl })).toBeNull();
    expect(called).toEqual(["https://img.example.com/redirect.jpg"]);
  });
});
