"use client";

import { useId, useState } from "react";
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import { cn } from "cn";
import { buildPartialDate, dateParts, daysOfMonth, weekdayOf } from "@/lib/core/partial-date";
import { field } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface DateFieldProps {
  // 和外面的标签关联起来
  id?: string;
  value: string;
  onChange: (value: string) => void;
}

/**
 * 日期只能从面板上选，不能打字：点一下弹出年 → 月 → 日的面板（见 DatePicker）。
 * 按钮里显示的就是存下来的写法：2019、2019-10 或者 2019-10-05，写到哪儿显示到哪儿。
 */
export function DateField({ id, value, onChange }: DateFieldProps) {
  const [picking, setPicking] = useState(false);
  // 按钮里的字：读屏软件念完标签（“入手日期”）接着念它是哪一天
  const textId = useId();

  return (
    <Popover open={picking} onOpenChange={setPicking}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          aria-describedby={textId}
          className={cn(
            "flex h-10 w-full min-w-0 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-left text-base md:text-sm",
            field,
            value === "" && "text-muted-foreground",
          )}
        >
          <span id={textId} className="min-w-0 flex-1 truncate">
            {value === "" ? "选择日期" : value}
          </span>
          <CalendarDaysIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="选择日期" className="gap-0 overflow-hidden p-0">
        {/* 每次打开都从头来：面板停在哪一层，按当时选到的日期定 */}
        {picking && (
          <DatePicker value={value} onChange={onChange} onDone={() => setPicking(false)} />
        )}
      </PopoverContent>
    </Popover>
  );
}

type Level = "year" | "month" | "day";

// 年份一页二十年：再多就得滚很久，干脆翻页，往早的年代能一直翻到公元 1 年
const YEARS_PER_PAGE = 20;
// 星期日打头，和常见的日历一样
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const cellClass =
  "flex h-9 items-center justify-center rounded-lg text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";
const cellOn = "bg-primary text-primary-foreground hover:bg-primary/90";
// 面板顶上的小按钮：面包屑、翻页、清除
const chipClass =
  "flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-30";

/** 面板顶上的面包屑：点一下回到那一层重选 */
function Crumb({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-md px-1.5 py-0.5 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </button>
  );
}

/**
 * 从日历上一层层往里选：先选年，选完自动进到月份；选了月，自动进到日子；选了日子面板就收起。
 * 任何一层停下都算选好了：年份一选上就写进表单，月份、日子也一样，所以点别处收起就是“只到这一层”。
 * 顶上的面包屑能回到前面那一层重选。
 */
function DatePicker({
  value,
  onChange,
  onDone,
}: {
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
}) {
  const parts = dateParts(value);
  // 一打开停在要接着选的那一层：没选年就选年，选了年就选月，选了月就选日子
  const [level, setLevel] = useState<Level>(() =>
    parts?.month ? "day" : parts ? "month" : "year",
  );
  // 最新的一页到明年为止；一打开翻到选中的那一年所在的那一页
  const newestYear = new Date().getFullYear() + 1;
  const lastPage = Math.floor((newestYear - 1) / YEARS_PER_PAGE);
  const [page, setPage] = useState(() =>
    Math.min(lastPage, Math.max(0, Math.floor((newestYear - (parts?.year ?? newestYear)) / YEARS_PER_PAGE))),
  );
  const years = Array.from(
    { length: YEARS_PER_PAGE },
    (_, index) => newestYear - page * YEARS_PER_PAGE - index,
  ).filter((year) => year >= 1);

  // 年一定有（没有的话停在选择年份那一层），月和日要看选到哪儿了
  const year = parts?.year;
  const month = parts?.month ?? null;
  const day = parts?.day ?? null;

  // 回头换年份时，原来选的月、日能留的留着，留不住的由 buildPartialDate 去掉
  const pickYear = (next: number) => {
    onChange(buildPartialDate(next, month, day));
    setLevel("month");
  };

  return (
    <div>
      <PickerHeader
        level={level}
        page={page}
        lastPage={lastPage}
        years={years}
        year={year}
        month={month}
        value={value}
        onPage={setPage}
        onLevel={setLevel}
        onClear={() => {
          onChange("");
          onDone();
        }}
      />

      {level === "year" && (
        <div className="grid grid-cols-4 gap-1 p-2">
          {years.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === year}
              onClick={() => pickYear(item)}
              className={cn(cellClass, item === year && cellOn)}
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {level === "month" && year !== undefined && (
        <div className="grid grid-cols-4 gap-1 p-2">
          {Array.from({ length: 12 }, (_, index) => index + 1).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === month}
              onClick={() => {
                onChange(buildPartialDate(year, item, day));
                setLevel("day");
              }}
              className={cn(cellClass, item === month && cellOn)}
            >
              {item}月
            </button>
          ))}
        </div>
      )}

      {level === "day" && year !== undefined && month !== null && (
        <DayGrid
          year={year}
          month={month}
          day={day}
          onPick={(item) => {
            onChange(buildPartialDate(year, month, item));
            onDone();
          }}
        />
      )}

      {/* 年份一选上就已经写好了，月和日是多走的两步 */}
      {level !== "year" && (
        <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          {level === "month" ? "只要年份就行的话，点别处收起" : "只要年月就行的话，点别处收起"}
        </p>
      )}
    </div>
  );
}

/**
 * 面板顶上那一行：选年份时是往早、往晚翻页和这一页的年份范围；
 * 选月、选日时是面包屑，点一下回到前面那一层重选（年一定有，月要到选日子的时候才有）。最右边是“清除”。
 */
function PickerHeader({
  level,
  page,
  lastPage,
  years,
  year,
  month,
  value,
  onPage,
  onLevel,
  onClear,
}: {
  level: Level;
  page: number;
  lastPage: number;
  years: number[];
  year: number | undefined;
  month: number | null;
  // 已经选了日期时才有“清除”
  value: string;
  onPage: (page: number) => void;
  onLevel: (level: Level) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
      {level === "year" ? (
        <>
          <button
            type="button"
            aria-label="更晚的年份"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
            className={chipClass}
          >
            <ChevronLeftIcon className="size-4" />
          </button>
          <span className="min-w-0 flex-1 text-center font-medium">
            {years[years.length - 1]} – {years[0]}
          </span>
          <button
            type="button"
            aria-label="更早的年份"
            disabled={page === lastPage}
            onClick={() => onPage(page + 1)}
            className={chipClass}
          >
            <ChevronRightIcon className="size-4" />
          </button>
        </>
      ) : (
        <>
          {year !== undefined && (
            <>
              <Crumb onClick={() => onLevel("year")}>{year}年</Crumb>
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
            </>
          )}
          {level === "day" && month !== null && (
            <>
              <Crumb onClick={() => onLevel("month")}>{month}月</Crumb>
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
            </>
          )}
          <span className="px-1 text-muted-foreground">
            {level === "month" ? "选择月份" : "选择日子"}
          </span>
        </>
      )}
      {value !== "" && (
        <button
          type="button"
          onClick={() => {
            onClear();
          }}
          className={cn(chipClass, "ml-auto")}
        >
          清除
        </button>
      )}
    </div>
  );
}

/**
 * 选日子的那一格：星期几打头的一行，下面是这个月的每一天。
 * 前面空出来的几格是这个月 1 号前面的星期几。点一天就选好，面板收起（见 onPick）。
 */
function DayGrid({
  year,
  month,
  day,
  onPick,
}: {
  year: number;
  month: number;
  day: number | null;
  onPick: (day: number) => void;
}) {
  return (
    <div className="p-2">
      <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
        {WEEKDAYS.map((name) => (
          <span key={name} className="flex h-7 items-center justify-center">
            {name}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {/* 前面空出来的几格是这个月 1 号前面的星期几 */}
        {Array.from({ length: weekdayOf(year, month, 1) }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}
        {Array.from({ length: daysOfMonth(year, month) }, (_, index) => index + 1).map(
          (item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === day}
              onClick={() => {
                onPick(item);
              }}
              className={cn(cellClass, item === day && cellOn)}
            >
              {item}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
