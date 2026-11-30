"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { CalendarDaysIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import {
  buildPartialDate,
  dateParts,
  daysOfMonth,
  formatDateTyping,
  parsePartialDate,
  weekdayOf,
} from "@/lib/partial-date";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** 日期写得读不出来时，输入框下面的一句话 */
export const DATE_ERROR = "日期不对，可以写成 2019、2019-10 或者 2019-10-05";

interface DateInputProps {
  id?: string;
  // 这个日期叫什么，比如“入手日期”。读屏软件念日历按钮时用得上
  label?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}

/**
 * 日期写到哪儿都行：2019、2019-10、2019-10-05。两条路：
 * - 打字：一路往下打的时候横线自己补上（见 formatDateTyping），离开输入框时顺手规范成一种写法（2017-3-3 → 2017-03-03）；
 * - 从日历上选：点右边的图标，面板上一层层往里选，先年、再月、再日子（见 DatePicker）。
 * 读不出来的原样留着，让人看见是哪里不对，由外面标红。
 */
export function DateInput({ id, label, value, onChange, invalid }: DateInputProps) {
  const [picking, setPicking] = useState(false);

  return (
    <Popover open={picking} onOpenChange={setPicking}>
      {/* 面板对着整个输入框摆，不是对着右边那个小图标 */}
      <PopoverAnchor asChild>
        <div className="relative">
          <Input
            id={id}
            // 手机上调数字键盘：不用自己敲横线
            inputMode="numeric"
            autoComplete="off"
            placeholder="2019 / 2019-10 / 2019-10-05"
            aria-invalid={invalid}
            className="pr-10"
            value={value}
            onChange={(event) => {
              const next = event.target.value;
              // 光标在末尾一路往下打时才整理。在中间改的话，动了文字会让光标跳走，所以照原样留着
              const atEnd = event.target.selectionStart === next.length;
              onChange(atEnd ? formatDateTyping(next) : next);
            }}
            onBlur={() => {
              const parsed = parsePartialDate(value);
              if (parsed.ok && parsed.value !== value.trim()) onChange(parsed.value ?? "");
            }}
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={label ? `从日历上选${label}` : "从日历上选"}
              className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <CalendarDaysIcon className="size-4" />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent align="end" aria-label="选择日期" className="gap-0 overflow-hidden p-0">
        {/* 每次打开都从头来：面板停在哪一层，按当时输入框里的日期定 */}
        {picking && (
          <DatePicker value={value} onChange={onChange} onDone={() => setPicking(false)} />
        )}
      </PopoverContent>
    </Popover>
  );
}

type Level = "year" | "month" | "day";

// 面板上从明年往回到 1900 年。再往后的、或者更早的年份，打字输入
const OLDEST_YEAR = 1900;
// 星期日打头，和常见的日历一样
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const cellClass =
  "flex h-9 items-center justify-center rounded-lg text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";
const cellOn = "bg-primary text-primary-foreground hover:bg-primary/90";

/** 面板顶上的面包屑：点一下回到那一层重选 */
function Crumb({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md px-1.5 py-0.5 font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </button>
  );
}

/**
 * 从日历上一层层往里选：先选年，选完自动进到月份；选了月，自动进到日子；选了日子面板就收起。
 * 任何一层停下都算填好了：年份一选上就写进输入框，月份、日子也一样，所以点别处收起就是“只到这一层”。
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
  const thisYear = new Date().getFullYear();
  const years = Array.from(
    { length: thisYear + 1 - OLDEST_YEAR + 1 },
    (_, index) => thisYear + 1 - index,
  );
  // 年一定有（没有的话停在选择年份那一层），月和日要看选到哪儿了
  const year = parts?.year;
  const month = parts?.month ?? null;
  const day = parts?.day ?? null;

  // 年份是一长串，打开时滚到选中的那一年；没选过就滚到今年
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const current = currentRef.current;
    if (list && current) {
      list.scrollTop = current.offsetTop + current.offsetHeight / 2 - list.clientHeight / 2;
    }
  }, [level]);

  // 回头换年份时，原来选的月、日能留的留着，留不住的由 buildPartialDate 去掉
  const pickYear = (next: number) => {
    onChange(buildPartialDate(next, month, day));
    setLevel("month");
  };

  return (
    <div>
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        {level !== "year" && year !== undefined && (
          <>
            <Crumb onClick={() => setLevel("year")}>{year}年</Crumb>
            <ChevronRightIcon className="size-3.5 text-muted-foreground/70" />
          </>
        )}
        {level === "day" && month !== null && (
          <>
            <Crumb onClick={() => setLevel("month")}>{month}月</Crumb>
            <ChevronRightIcon className="size-3.5 text-muted-foreground/70" />
          </>
        )}
        <span className="px-1 text-muted-foreground">
          {level === "year" ? "选择年份" : level === "month" ? "选择月份" : "选择日子"}
        </span>
        {value !== "" && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              onDone();
            }}
            className="ml-auto rounded-md px-1.5 py-0.5 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            清除
          </button>
        )}
      </div>

      {level === "year" && (
        <div ref={listRef} className="relative grid max-h-60 grid-cols-4 gap-1 overflow-y-auto p-2">
          {years.map((item) => (
            <button
              key={item}
              type="button"
              ref={item === (year ?? thisYear) ? currentRef : undefined}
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
                    onChange(buildPartialDate(year, month, item));
                    onDone();
                  }}
                  className={cn(cellClass, item === day && cellOn)}
                >
                  {item}
                </button>
              ),
            )}
          </div>
        </div>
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
