"use client";

// 选类别时弹窗的开合：新建类别、管理类别、改一个类别的字段（见 category-picker.tsx）。
// 一个类别一个模板：新建类别的表单和改字段的是同一张（见 ../template/template-dialog.tsx），
// 新建只有录入表单上那一个入口；改字段是从管理里点出来的，关掉之后回到管理。
import { useState } from "react";
import { withTemplate, type TemplateInfo } from "@/lib/templates/model";
import type { SavedFields } from "@/components/item-form/template/use-template-draft";

export function useCategoryDialogs({
  templates,
  onTemplatesChange,
}: {
  templates: TemplateInfo[];
  onTemplatesChange: (next: TemplateInfo[]) => void;
}) {
  // “管理类别”那个弹窗开没开
  const [managing, setManaging] = useState(false);
  // 正在填着的表单："new" 是新建类别，否则是正在改字段的那个模板。没有时是 null
  const [editing, setEditing] = useState<TemplateInfo | "new" | null>(null);

  const newCategory = () => setEditing("new");
  // 管理先收起来，改完字段的表单关掉时再回来
  const editTemplate = (template: TemplateInfo) => {
    setManaging(false);
    setEditing(template);
  };
  const closeFields = () => {
    setEditing(null);
    if (editing !== "new") setManaging(true);
  };
  // 存好了：模板的清单跟着换。刚新建的类别留在表单上，交给选类别的那一块去选中；改完字段的回到管理
  const savedFields = ({ template, category }: SavedFields) => {
    onTemplatesChange(withTemplate(templates, template));
    setEditing(null);
    if (!category) setManaging(true);
  };

  return {
    managing,
    setManaging,
    editing,
    newCategory,
    editTemplate,
    closeFields,
    savedFields,
  };
}
