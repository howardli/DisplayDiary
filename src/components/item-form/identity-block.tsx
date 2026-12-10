"use client";

// 作品还没定下来的那一块：标题（新建时带联想；编辑一件自由添加的只是一个输入框），和一两句指路的话。
// 作品定了以后换成作品卡，见 work-block.tsx。
import Link from "next/link";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { onDouban } from "@/lib/catalog/douban/link";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { Field } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";
import { goldLinkClass } from "@/components/shared/link-classes";
import { TitlePicker } from "@/components/item-form/title/title-picker";

/** 标题下面的一句小字：指一条路，不解释道理。 */
function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[13px] leading-relaxed text-muted-foreground">{children}</p>
  );
}

export function IdentityBlock({
  form,
  template,
  layout,
  searchLink,
  changeTitle,
  createNew,
  pickEdition,
  pickWork,
}: {
  form: FormState;
  template: TemplateDef;
  layout: FormLayout;
  // 去别的页面重新搜的地址，照片和名字跟着走
  searchLink: string;
  changeTitle: (title: string) => void;
  // 点了联想底下的“新建《标题》”：名字就是它，其余的自己填
  createNew: (title: string) => void;
  pickEdition: (edition: EditionLookup) => void;
  pickWork: (work: WorkLookup) => void;
}) {
  const { editing, free, pickFirst } = layout;
  return (
    <div className="flex flex-col gap-3">
      {editing && !pickFirst ? (
        // 编辑时标题是那样东西的名字：自己录的能改名，目录里的只能看。
        // 不出联想：从联想里点一个别的版本，那是另录一件，不是改这一件
        <Field
          label="标题"
          render={(id) => (
            <Input
              id={id}
              value={form.title}
              readOnly={form.workSource === "catalog"}
              required
              autoComplete="off"
              onChange={(event) => changeTitle(event.target.value)}
            />
          )}
        />
      ) : (
        // 新建的带联想。编辑一件还没挂着作品的（自由添加的正要改成书、唱片、游戏）也带：
        // 从联想里选了一个，这一件就改挂在它上面；点“新建”就自己填
        <TitlePicker
          template={template}
          value={form.title}
          onChange={changeTitle}
          onCreateNew={createNew}
          onPickEdition={pickEdition}
          onPickWork={pickWork}
        />
      )}

      {free && !editing && (
        <Hint>
          是书、唱片或者游戏？
          <Link href={searchLink} className={cn(goldLinkClass, "ml-1")}>
            搜一下目录
          </Link>
          ，资料都是现成的
        </Hint>
      )}
      {pickFirst && (
        // 自带的模板一开头只出标题（见 form-layout.ts 的 pickFirst）：交代清楚两条路，从目录里选，或者自己填
        <Hint>
          搜到就点一下，资料跟着带出来；目录里没有的，点“新建”自己填
          {onDouban(template.id) && "，或者贴一条豆瓣链接"}。
        </Hint>
      )}
    </div>
  );
}
