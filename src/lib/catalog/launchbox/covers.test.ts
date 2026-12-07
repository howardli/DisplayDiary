import { describe, expect, it } from "vitest";
import { IMAGE_URL, type LaunchBoxCover, type LaunchBoxEntry } from "./metadata.ts";
import { coverUrl, pickCover } from "./covers.ts";

const cover = (region: string | null, fileName: string, url?: string): LaunchBoxCover => ({ region, fileName, url });
// 条目只用到平台和封面两样
const entry = (platform: string, covers: LaunchBoxCover[]): LaunchBoxEntry => ({ platform, covers }) as unknown as LaunchBoxEntry;
const picked = (platform: string, covers: LaunchBoxCover[]): string | null => coverUrl(pickCover(entry(platform, covers)));

describe("一个条目只用一张封面", () => {
  it("国行、港版、台版在所有平台上都排最前面", () => {
    expect(picked("Nintendo Switch", [cover("North America", "na.jpg"), cover("Hong Kong", "hk.jpg")])).toBe(`${IMAGE_URL}/hk.jpg`);
    expect(picked("PC", [cover("Japan", "jp.jpg"), cover("Hong Kong", "hk.jpg")])).toBe(`${IMAGE_URL}/hk.jpg`);
    expect(picked("PC", [cover("Hong Kong", "hk.jpg"), cover("China", "cn.jpg")])).toBe(`${IMAGE_URL}/cn.jpg`);
    expect(picked("Sony Playstation 4", [cover("North America", "na.jpg"), cover("Taiwan", "tw.jpg")])).toBe(`${IMAGE_URL}/tw.jpg`);
  });

  it("电脑、Xbox、PS3/PS4/PS5 上买港版最多，港版的图又是美版那一张：欧美排在日版前面，亚版再往前", () => {
    expect(picked("PC", [cover("Japan", "jp.jpg"), cover("North America", "na.jpg")])).toBe(`${IMAGE_URL}/na.jpg`);
    expect(picked("Microsoft Xbox 360", [cover("Japan", "jp.jpg"), cover("United States", "us.jpg")])).toBe(`${IMAGE_URL}/us.jpg`);
    expect(picked("Sony Playstation 3", [cover("Japan", "jp.jpg"), cover("North America", "na.jpg")])).toBe(`${IMAGE_URL}/na.jpg`);
    expect(picked("PC", [cover("North America", "na.jpg"), cover("Asia", "asia.jpg")])).toBe(`${IMAGE_URL}/asia.jpg`);
  });

  it("任天堂的机器和掌机、PSP/PSV、PS1/PS2、土星、DC 上买日版最多：日版排在欧美前面", () => {
    for (const platform of ["Nintendo Switch", "Nintendo Entertainment System", "Super Nintendo Entertainment System", "Sony Playstation 2", "Sony PSP", "Sony Playstation Vita", "Sega Saturn", "Sega Dreamcast"]) {
      expect(picked(platform, [cover("North America", "na.jpg"), cover("Japan", "jp.jpg")]), platform).toBe(`${IMAGE_URL}/jp.jpg`);
    }
  });

  it("没标地区的多半是最初传上去的那张：比后面那些单一国家的通用，排在 World 后面", () => {
    expect(picked("PC", [cover("Japan", "jp.jpg"), cover(null, "none.jpg")])).toBe(`${IMAGE_URL}/none.jpg`);
    expect(picked("PC", [cover("World", "world.jpg"), cover(null, "none.jpg")])).toBe(`${IMAGE_URL}/world.jpg`);
    expect(picked("Nintendo Switch", [cover(null, "none.jpg"), cover("Japan", "jp.jpg")])).toBe(`${IMAGE_URL}/jp.jpg`);
  });

  it("单子里没有的地区排在最后", () => {
    expect(picked("PC", [cover("Somewhere", "s.jpg"), cover("France", "fr.jpg")])).toBe(`${IMAGE_URL}/fr.jpg`);
    expect(picked("PC", [cover("Somewhere", "s.jpg")])).toBe(`${IMAGE_URL}/s.jpg`);
  });

  it("同一个地区有好几张时取地址排在最前面的那张，不看文件里的先后", () => {
    const covers = [cover("North America", "b.jpg"), cover("North America", "a.jpg")];
    expect(picked("PC", covers)).toBe(`${IMAGE_URL}/a.jpg`);
    expect(picked("PC", [...covers].reverse())).toBe(`${IMAGE_URL}/a.jpg`);
    const urls = [cover("Japan", "ignored.jpg", "https://img/b.jpg"), cover("Japan", "ignored.jpg", "https://img/a.jpg")];
    expect(picked("Nintendo Switch", urls)).toBe("https://img/a.jpg");
  });

  it("没有图的封面不算；一张都没有时是 null", () => {
    expect(picked("PC", [cover("Japan", ""), cover("North America", "")])).toBeNull();
    expect(picked("PC", [])).toBeNull();
    expect(picked("PC", [cover("Japan", ""), cover("Europe", "eu.jpg")])).toBe(`${IMAGE_URL}/eu.jpg`);
  });
});

describe("一张封面的地址", () => {
  it("直接给了地址用那个，不然按文件名去图片服务器上取；两样都没有或者没有封面时是 null", () => {
    expect(coverUrl(cover(null, "x.jpg"))).toBe(`${IMAGE_URL}/x.jpg`);
    expect(coverUrl(cover(null, "x.jpg", "https://img/y.jpg"))).toBe("https://img/y.jpg");
    expect(coverUrl(cover("Japan", ""))).toBeNull();
    expect(coverUrl(null)).toBeNull();
  });
});
