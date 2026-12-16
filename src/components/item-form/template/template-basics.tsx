"use client";

// 类别字段表单最上面的两块：新建类别时才有名字（以后改名在“管理类别”里）；自己建的类别才有“区分实体和数字”；
// 再往下是每个类别都有的默认字段的说明。
import { CATEGORY_NAME_MAX } from "@/lib/categories/model";
import { DEFAULT_FIELDS } from "@/lib/templates/built-in";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/**
 * 自己建的类别才有的两项。creating 说的是这次是不是新建类别：新建时先给名字，
 * 已有的类别名字不在这儿改，名字和它的模板始终一样。
 */
export function TemplateBasics({
  creating,
  name,
  setName,
  hasFormat,
  setHasFormat,
}: {
  creating: boolean;
  name: string;
  setName: (name: string) => void;
  hasFormat: boolean;
  setHasFormat: (on: boolean) => void;
}) {
  return (
    <>
      {creating && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="category-name">名字</Label>
          <Input
            id="category-name"
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            autoFocus
            required
            placeholder="比如 手办、电影"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      )}

      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] font-medium">区分实体和数字</span>
          <span className="text-xs leading-relaxed text-muted-foreground">
            开了之后藏品多一项“形态”，藏品层的字段可以只给实体或只给数字用。
            录过东西之后就不能再改了
          </span>
        </span>
        <Switch
          checked={hasFormat}
          // 已经有按这个类别记的版本之后不能再改：要知道得查数据库，所以交给服务器拦
          onCheckedChange={setHasFormat}
        />
      </label>
    </>
  );
}

/** 每个类别都有的字段（名称、两个日期、备注）的说明。 */
export function DefaultFieldsNote() {
  // 每个类别都有这三个。它们记在藏品自己身上，不在下面各层的字段清单里，所以删不掉也改不了。
  // 不用 section：下面每一层才是一个 section
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border px-4 py-3">
      <h3 className="text-[13px] font-medium">默认字段</h3>
      <p className="text-sm">{DEFAULT_FIELDS.map((field) => field.label).join("、")}</p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        每个类别都有，不用加，也删不掉、改不了。名称必填，是这件东西叫什么；
        两个日期选填，从面板上选，可以只选到年或者年月。失去日期录入的时候不出，编辑的时候才补。
        备注随便写，你手里这一份的价格、新旧、放在哪儿都写在它里面。
      </p>
    </div>
  );
}
