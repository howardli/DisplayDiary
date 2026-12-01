// 录入表单提交给服务器的数据结构。表单（客户端）和保存逻辑（服务器）共用。

import { z } from "zod";
import { RELATION_TYPE_IDS } from "@/lib/templates/registry";
import { DATE_HINT, dateSchema } from "@/lib/templates/validation";
import { MAX_TAGS, TAG_NAME_MAX } from "@/lib/tags/normalize";

export const MAX_PHOTOS = 50;

// 空字符串和 null 都当作没填。
const blankToUndefined = (value: unknown) =>
  value === "" || value === null ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(
    blankToUndefined,
    z
      .string({ error: "格式不对" })
      .trim()
      .min(1)
      .max(max, { error: "太长了" })
      .optional(),
  );

// 两个日期都可以不填，或者只写到年、年月
const optionalDate = () => {
  const invalid = `日期格式不对，${DATE_HINT}`;
  return z.preprocess(
    blankToUndefined,
    dateSchema(() => () => invalid, invalid).optional(),
  );
};

// 价格传最小货币单位的整数，比如分。
const optionalPrice = () =>
  z.preprocess(
    blankToUndefined,
    z
      .number({ error: "价格要是数字" })
      .int({ error: "价格最多精确到分" })
      .min(0, { error: "价格不能是负数" })
      .max(1_000_000_000_000, { error: "价格太大了" })
      .optional(),
  );

export const itemPayloadSchema = z.object({
  // 编辑时带上要修改的藏品
  id: z.uuid({ error: "藏品编号不对" }).optional(),

  // 类别的编号。自由添加的是 other
  category: z
    .string({ error: "请选择类别" })
    .trim()
    .min(1, { error: "请选择类别" })
    .max(64, { error: "类别的编号不对" }),

  // 标签的名字。没传表示不改
  tags: z
    .array(z.string().trim().min(1).max(TAG_NAME_MAX))
    .max(MAX_TAGS, { error: `标签最多 ${MAX_TAGS} 个` })
    .optional(),

  // 有作品层时就是作品标题，否则是自己起的标题
  title: z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : value),
    z
      .string({ error: "请填写标题" })
      .min(1, { error: "请填写标题" })
      .max(300, { error: "标题太长了" }),
  ),

  // 新建藏品时三选一：选用已有版本、在已有作品下新增版本、新建作品
  editionId: z.uuid({ error: "版本编号不对" }).optional(),
  workId: z.uuid({ error: "作品编号不对" }).optional(),

  // 各层的字段取值，键是字段名。具体规则由类别的字段定义决定。
  work: z.record(z.string(), z.unknown()).optional(),
  edition: z.record(z.string(), z.unknown()).optional(),
  item: z.record(z.string(), z.unknown()),

  // 这个作品指向其他作品的关系
  relations: z
    .array(
      z.object({
        type: z.enum(RELATION_TYPE_IDS, { error: "关系类型不对" }),
        toWorkId: z.uuid({ error: "关联的作品不对" }),
      }),
    )
    .max(20, { error: "关联作品太多了" })
    .optional(),

  // 所有类别共通的信息。两个日期可以只写到年或者年月，见 src/lib/partial-date.ts
  acquiredAt: optionalDate(),
  // 失去日期：不再拥有它的那一天。还留着的不传
  lostAt: optionalDate(),
  price: optionalPrice(),
  currency: optionalText(8),
  source: optionalText(200),
  location: optionalText(200),
  notes: z.preprocess(
    blankToUndefined,
    z.string().trim().max(5000, { error: "备注太长了" }).optional(),
  ),

  // 放进哪个展示区。不传表示还没归类。
  areaId: z.preprocess(
    blankToUndefined,
    z.uuid({ error: "展示区的编号不对" }).optional(),
  ),

  // 照片的顺序就是显示顺序
  photos: z
    .array(
      z.object({
        mediaId: z.uuid({ error: "照片编号不对" }),
        isCover: z.boolean(),
      }),
    )
    .max(MAX_PHOTOS, { error: `照片最多 ${MAX_PHOTOS} 张` }),

  // 版本的官方封面。数字版没有照片，用的就是它。选用已有版本时没传表示保持原样。
  editionCoverMediaId: z.preprocess(
    blankToUndefined,
    z.uuid({ error: "封面编号不对" }).optional(),
  ),
});

export type ItemPayload = z.output<typeof itemPayloadSchema>;
