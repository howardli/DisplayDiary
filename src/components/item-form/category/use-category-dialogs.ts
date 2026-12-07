"use client";

// 选类别时弹窗的开合：新建类别、管理类别和模板、新建或修改模板（见 category-picker.tsx）。
// 改模板的弹窗是从前两个里点出来的：关掉之后回到原来那个弹窗；从“新建类别”里新建了模板，回到那儿时替人选上它。
import { useState } from "react";
import type { TemplateInfo } from "@/lib/templates/model";

export function useCategoryDialogs({
  templates,
  onTemplatesChange,
}: {
  templates: TemplateInfo[];
  onTemplatesChange: (next: TemplateInfo[]) => void;
}) {
  // 打开的是哪个弹窗：新建类别，或者管理
  const [dialog, setDialog] = useState<"new" | "manage" | null>(null);
  // 正在新建（"new"）或者修改的模板。没有时是 null
  const [editing, setEditing] = useState<TemplateInfo | "new" | null>(null);
  // 模板的弹窗关掉之后，回到原来那个弹窗
  const [backTo, setBackTo] = useState<"new" | "manage" | null>(null);
  // 刚建好的模板：回到新建类别时替人选上
  const [freshTemplate, setFreshTemplate] = useState<string | null>(null);

  const editTemplate = (target: TemplateInfo | "new", from: "new" | "manage") => {
    setDialog(null);
    setBackTo(from);
    setEditing(target);
  };
  const closeTemplate = () => {
    setEditing(null);
    if (backTo) setDialog(backTo);
  };
  const savedTemplate = (saved: TemplateInfo) => {
    onTemplatesChange(
      templates.some((item) => item.id === saved.id)
        ? templates.map((item) => (item.id === saved.id ? saved : item))
        : [...templates, saved],
    );
    setEditing(null);
    if (backTo === "new") setFreshTemplate(saved.id);
    if (backTo) setDialog(backTo);
  };

  return {
    dialog,
    setDialog,
    editing,
    setEditing,
    freshTemplate,
    setFreshTemplate,
    editTemplate,
    closeTemplate,
    savedTemplate,
  };
}
