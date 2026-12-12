"use client";

// 模板表单最上面的两块：自己建的模板才有名字和“区分实体和数字”；再往下是每个模板都有的默认字段的说明。
import { TEMPLATE_NAME_MAX } from "@/lib/templates/fields";
import { DEFAULT_FIELDS } from "@/lib/templates/built-in";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/** 自己建的模板的两项：名字，和区分不区分实体和数字。isNew 说的是这次是不是新建。 */
export function TemplateBasics({
  name,
  setName,
  hasFormat,
  setHasFormat,
  isNew,
}: {
  name: string;
  setName: (name: string) => void;
  hasFormat: boolean;
  setHasFormat: (on: boolean) => void;
  isNew: boolean;
}) {
  return (
    <>
        <div className="flex flex-col gap-2">
          <Label htmlFor="template-name">名字</Label>
          <Input
            id="template-name"
            value={name}
            maxLength={TEMPLATE_NAME_MAX}
            autoFocus={isNew}
            required
            placeholder="比如 手办、电影"
            onChange={(event) => setName(event.target.value)}
          />
        </div>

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
            // 已经有按这个模板记的版本之后不能再改：要知道得查数据库，所以交给服务器拦
            onCheckedChange={setHasFormat}
          />
        </label>
    </>
  );
}

/** 每个模板都有的字段（名称、两个日期、备注）的说明。 */
export function DefaultFieldsNote() {
  // 每个模板都有这三个。它们记在藏品自己身上，不在下面各层的字段清单里，所以删不掉也改不了。
  // 不用 section：下面每一层才是一个 section
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border px-4 py-3">
      <h3 className="text-[13px] font-medium">默认字段</h3>
      <p className="text-sm">{DEFAULT_FIELDS.map((field) => field.label).join("、")}</p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        每个模板都有，不用加，也删不掉、改不了。名称必填，是这件东西叫什么；
        两个日期选填，从面板上选，可以只选到年或者年月。失去日期录入的时候不出，编辑的时候才补。
        备注随便写，你手里这一份的价格、新旧、放在哪儿都写在它里面。
      </p>
    </div>
  );
}
