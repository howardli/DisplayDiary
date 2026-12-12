"use client";

import { useState } from "react";
import { ChevronDownIcon, PlusIcon, SearchIcon } from "lucide-react";
import { cn } from "cn";
import { Command, CommandItem, CommandList } from "@/components/ui/command";
// 这个组件的参数也叫 field（字段的定义），所以样式换个名字引进来
import { field as fieldClass } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { FieldDef } from "@/lib/templates/definition";
import { canAddCustomOption, matchingOptions } from "./chip-model";

const labelOf = (field: FieldDef, value: string) =>
  field.options?.find((option) => option.value === value)?.label ?? value;

/** 可以选多项的字段。点开一个带搜索的列表来勾选。 */
export function MultiSelect({
  field,
  selected,
  onChange,
}: {
  field: FieldDef;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const options = field.options ?? [];
  const keyword = search.trim();
  const matches = matchingOptions(options, keyword, selected);
  const canAdd = canAddCustomOption(field.allowCustom, selected, keyword);

  const toggle = (value: string) =>
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );

  const close = () => {
    setOpen(false);
    setSearch("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={field.label}
          className={cn(
            "flex h-10 w-full min-w-0 items-center gap-2 rounded-xl px-3.5 text-left text-base md:text-sm",
            fieldClass,
          )}
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              selected.length === 0 && "text-muted-foreground",
            )}
          >
            {selected.length > 0
              ? selected.map((value) => labelOf(field, value)).join("、")
              : (field.placeholder ?? "未选择")}
          </span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command shouldFilter={false}>
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={search}
              placeholder={field.allowCustom ? "搜索，或者输入新选项" : "搜索"}
              className="h-6 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                // 在输入框里按回车，如果有可以添加的新选项就添加它
                if (event.key === "Enter" && canAdd) {
                  event.preventDefault();
                  onChange([...selected, keyword]);
                  setSearch("");
                }
              }}
            />
          </div>
          <CommandList className="max-h-64">
            {canAdd && (
              <CommandItem
                value={`__add__${keyword}`}
                onSelect={() => {
                  onChange([...selected, keyword]);
                  setSearch("");
                }}
              >
                <PlusIcon className="size-4" />
                添加“{keyword}”
              </CommandItem>
            )}
            {matches.length === 0 && !canAdd && (
              <p className="px-3 py-4 text-center text-sm text-muted-foreground">
                没有匹配的选项
              </p>
            )}
            {matches.map((option) => {
              const checked = selected.includes(option.value);
              return (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  data-checked={checked}
                  className={cn(checked && "font-medium")}
                  onSelect={() => toggle(option.value)}
                >
                  {option.label}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
