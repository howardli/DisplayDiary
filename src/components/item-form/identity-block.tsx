"use client";

// 作品还没定下来的那一组：标题（新建时带联想，编辑时只是一个输入框）、挂着哪个版本（编辑时能换），和几句说明。
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { TemplateDef } from "@/lib/templates/definition";
import { editionSummary } from "@/lib/templates/values";
import { Field } from "./form-bits";
import type { FormLayout } from "./form-layout";
import type { FormState } from "./form-state";
import { TitlePicker } from "@/components/item-form/title/title-picker";

export function IdentityBlock({
  form,
  template,
  layout,
  searchLink,
  changeTitle,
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
  pickEdition: (edition: EditionLookup) => void;
  pickWork: (work: WorkLookup) => void;
  // 编辑时的“换成别的版本”
  swapVersion: () => void;
}) {
  const { editing, free, editionStep } = layout;
  return (
  <>
    {editing ? (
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
      <TitlePicker
        template={template}
        value={form.title}
        onChange={changeTitle}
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
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-foreground/[0.04] py-3 pr-3 pl-5 text-sm">
        <span className="min-w-0 flex-1">
          挂的是这个版本
          {editionSummary(template, form.edition) && (
            <>
              ：<span className="text-muted-foreground">{editionSummary(template, form.edition)}</span>
            </>
          )}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={swapVersion}>
          换成别的版本
        </Button>
      </div>
    )}

    {free && !editing && (
      <p className="text-sm leading-relaxed text-muted-foreground">
        是书、唱片或者游戏？
        <Link
          href={searchLink}
          className="ml-1 rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          搜一下目录
        </Link>
        ；豆瓣上的书和唱片，把条目链接贴到上面就行。信息都不用自己填。
      </p>
    )}
  </>
  );
}
