// 录入表单提交给服务器的数据结构。表单（客户端）和保存逻辑（服务器）共用。

import { z } from "zod";
import { MAX_PHOTOS, TITLE_MAX } from "../add/flow.ts";
import { DATE_HINT, dateSchema } from "../templates/validation.ts";
import { MAX_TAGS, TAG_NAME_MAX } from "../tags/normalize.ts";
import { RELATION_TYPE_IDS } from "../templates/built-in.ts";

// 空字符串和 null 都当作没填。
const blankToUndefined = (value: unknown) =>
  value === "" || value === null ? undefined : value;

// 两个日期都可以不填，或者只写到年、年月
const optionalDate = () => {
  const invalid = `日期格式不对，${DATE_HINT}`;
  return z.preprocess(
    blankToUndefined,
    dateSchema(() => () => invalid, invalid).optional(),
  );
};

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
      .max(TITLE_MAX, { error: "标题太长了" }),
  ),

  // 新建藏品时三选一：选用已有版本、在已有作品下新增版本、新建作品
  editionId: z.uuid({ error: "版本编号不对" }).optional(),
  workId: z.uuid({ error: "选中的编号不对，请刷新页面重试" }).optional(),

  // 各层的字段取值，键是字段名。具体规则由类别的字段定义决定。
  work: z.record(z.string(), z.unknown()).optional(),
  edition: z.record(z.string(), z.unknown()).optional(),
  item: z.record(z.string(), z.unknown()),

  // 这个作品指向其他作品的关系
  relations: z
    .array(
      z.object({
        type: z.enum(RELATION_TYPE_IDS, { error: "关系类型不对" }),
        toWorkId: z.uuid({ error: "要关联的编号不对" }),
      }),
    )
    .max(20, { error: "关联得太多了" })
    .optional(),

  // 所有类别共通的信息，也就是每个模板都有的默认字段（见 src/lib/templates/built-in.ts 的 DEFAULT_FIELDS）。
  // 两个日期可以只写到年或者年月，见 src/lib/core/partial-date.ts
  acquiredAt: optionalDate(),
  // 失去日期：不再拥有它的那一天。还留着的不传
  lostAt: optionalDate(),
  notes: z.preprocess(
    blankToUndefined,
    z.string().trim().max(5000, { error: "备注太长了" }).optional(),
  ),

  // 放进哪个盒子。不传表示还没装盒。
  areaId: z.preprocess(
    blankToUndefined,
    z.uuid({ error: "盒子的编号不对" }).optional(),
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
