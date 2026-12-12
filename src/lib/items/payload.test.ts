import { describe, expect, it } from "vitest";
import { MAX_PHOTOS, TITLE_MAX } from "../add/flow.ts";
import { MAX_TAGS } from "../tags/normalize.ts";
import { itemPayloadSchema } from "./payload.ts";

const UUID = "0f1e2d3c-4b5a-4968-8777-66554433aabb";

const validPayload = () => ({
  category: "other",
  title: "测试藏品",
  item: {},
  areaId: UUID,
  photos: [],
});

describe("藏品提交校验（itemPayloadSchema）", () => {
  it("正常载荷可以通过，空字符串的可选字段规整为 undefined", () => {
    const parsed = itemPayloadSchema.safeParse({
      ...validPayload(),
      notes: "",
      acquiredAt: "",
      lostAt: null,
      editionCoverMediaId: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.notes).toBeUndefined();
      expect(parsed.data.acquiredAt).toBeUndefined();
      expect(parsed.data.lostAt).toBeUndefined();
      expect(parsed.data.editionCoverMediaId).toBeUndefined();
    }
  });

  it("标题长度上限（TITLE_MAX）生效", () => {
    expect(
      itemPayloadSchema.safeParse({ ...validPayload(), title: "字".repeat(TITLE_MAX) }).success,
    ).toBe(true);
    const over = itemPayloadSchema.safeParse({
      ...validPayload(),
      title: "字".repeat(TITLE_MAX + 1),
    });
    expect(over.success).toBe(false);
    if (!over.success) expect(over.error.issues[0]?.message).toContain("标题太长");
  });

  it("照片张数上限（MAX_PHOTOS）与编号格式校验生效", () => {
    const makePhotos = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        mediaId: `0f1e2d3c-4b5a-4968-8777-66554433${String(index).padStart(4, "0")}`,
        isCover: index === 0,
      }));
    expect(
      itemPayloadSchema.safeParse({ ...validPayload(), photos: makePhotos(MAX_PHOTOS) }).success,
    ).toBe(true);
    const over = itemPayloadSchema.safeParse({
      ...validPayload(),
      photos: makePhotos(MAX_PHOTOS + 1),
    });
    expect(over.success).toBe(false);
    if (!over.success) expect(over.error.issues[0]?.message).toContain(`最多 ${MAX_PHOTOS} 张`);

    expect(
      itemPayloadSchema.safeParse({
        ...validPayload(),
        photos: [{ mediaId: "not-a-uuid", isCover: true }],
      }).success,
    ).toBe(false);
  });

  it("标签个数上限（MAX_TAGS）生效", () => {
    const tags = Array.from({ length: MAX_TAGS + 1 }, (_, i) => `标签${i}`);
    const over = itemPayloadSchema.safeParse({ ...validPayload(), tags });
    expect(over.success).toBe(false);
  });
});
