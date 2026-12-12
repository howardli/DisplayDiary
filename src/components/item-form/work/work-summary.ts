// 作品卡和挑版本卡片上的纯展示文案计算（不依赖 React），供 work-block.tsx 和 version-picker.tsx 共用。
import type { EditionLookup } from "@/lib/items/types";
import { FORMAT_KEY, FORMAT_LABELS, type TemplateDef } from "@/lib/templates/definition";
import { attrLabel, badgeLabels, isFormat } from "@/lib/templates/values";
import { workNames } from "@/lib/works/names";
import type { FormState } from "@/components/item-form/form-state";

/** 表单里记着的是“选中的作品”的中文名和别名，字段名前面带着 work；交给 workNames 之前先对上名字。 */
export const formWorkNames = (
  form: Pick<FormState, "workChineseName" | "workAliases">,
): string[] => workNames({ chineseName: form.workChineseName, aliases: form.workAliases });

/**
 * 作品卡上标题下面的一行：作者或艺术家、开发商、流派这些作品自己的资料。
 * 版本的关键信息（平台、介质、发行日期、厂牌）归卡片底下版本那一行说（见 VersionLine），这里不再写一遍；
 * 版本层没有字段的模板没有那一行，才挪到这里来。
 */
export function identitySummary(
  template: TemplateDef,
  work: Record<string, unknown>,
  edition: Record<string, unknown>,
  withVersionLine: boolean,
): string {
  return [
    ...template.work
      .filter((field) => field.kind === "text")
      .map((field) => attrLabel(template, "work", work, field.key)),
    ...(withVersionLine
      ? []
      : [
          ...badgeLabels(template, edition),
          ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
        ]),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 卡片上说明“它来自哪儿”的一行小字。能不能改只看它（见 src/lib/items/source.ts）：
 * 目录里的东西和版本资料由目录维护，这里只填自己记的；自己录的随时能改。
 */
export function sourceLine(
  form: Pick<FormState, "workSource" | "editionSource" | "mode">,
  choosing: boolean,
): string {
  const thing =
    form.workSource === "catalog"
      ? "来自公共目录"
      : form.workSource === "own"
        ? "这样东西是你自己录的"
        : "";
  const edition = choosing
    ? ""
    : form.mode === "underWork"
      ? "新填的版本"
      : form.editionSource === "own"
        ? "版本是你填的"
        : "";
  return [thing, edition].filter(Boolean).join(" · ");
}

/**
 * 挑版本卡片上的两行字：第一行是角标上的字段（游戏的平台、唱片的介质），第二行是副标题（游戏的地区、书的出版社和年份）。
 * 自己录的版本这些都不填，只记了形态，第一行就写实体还是数字；连形态也没有的写“版本”。
 */
export function editionTileLines(
  template: TemplateDef | undefined,
  edition: Pick<EditionLookup, "editionAttributes">,
): [string, string] {
  if (!template) return ["版本", ""];
  const attributes = edition.editionAttributes;
  const shape = isFormat(attributes[FORMAT_KEY]) ? FORMAT_LABELS[attributes[FORMAT_KEY]] : "";
  return [
    badgeLabels(template, attributes).join("、") || shape || "版本",
    template.subtitle
      .map((key) => attrLabel(template, "edition", attributes, key))
      .filter(Boolean)
      .join(" · "),
  ];
}
