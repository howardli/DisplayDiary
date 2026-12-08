"use client";

// 作品还没定下来的那一组：标题（新建时带联想，编辑时只是一个输入框；编辑一件还没挂着作品的、正要改成书、唱片、游戏的也带联想）、
// 挂着哪个版本（编辑时能换），和几句说明。
import Link from "next/link";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { onDouban } from "@/lib/catalog/douban/link";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { EditionBar, Field } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";
import { goldLinkClass } from "@/components/shared/link-classes";
import { TitlePicker } from "@/components/item-form/title/title-picker";

export function IdentityBlock({
  form,
  template,
  layout,
  searchLink,
  changeTitle,
  createNew,
  pickEdition,
  pickWork,
  swapVersion,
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
  // 编辑时的“换成别的版本”
  swapVersion: () => void;
}) {
  const { editing, free, editionStep, pickFirst } = layout;
  return (
    <>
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

      {editing && form.workSource === "catalog" && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          《{form.title}》来自公共目录，它的信息由目录统一维护，这里只能改你自己记的这些。
        </p>
      )}
      {editing && form.workSource === "own" && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          《{form.title}》是你自己录的，基本信息可以改；改了，挂在它下面的别的藏品跟着变。
        </p>
      )}

      {/* 编辑时挂着版本：可以换成同一样东西下的别的版本 */}
      {editing && form.editionId && editionStep && (
        <EditionBar label="挂的是这个版本" template={template} edition={form.edition}>
          <Button type="button" size="sm" variant="outline" onClick={swapVersion}>
            换成别的版本
          </Button>
        </EditionBar>
      )}

      {free && !editing && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          是书、唱片或者游戏？
          <Link href={searchLink} className={cn(goldLinkClass, "ml-1")}>
            搜一下目录
          </Link>
          ；豆瓣上的书和唱片，把条目链接贴到上面就行。信息都不用自己填。
        </p>
      )}
      {pickFirst && (
        // 自带的模板一开头只出标题（见 form-layout.ts 的 pickFirst）：交代清楚两条路，从目录里选，或者自己填
        <p className="text-sm leading-relaxed text-muted-foreground">
          从上面搜到的里面选一个，它的资料跟着带出来，不用自己填；目录里没有的，点最底下的“新建”自己填
          {onDouban(template.id) && "，也可以把它的豆瓣条目链接贴到上面收录"}。
        </p>
      )}
    </>
  );
}
