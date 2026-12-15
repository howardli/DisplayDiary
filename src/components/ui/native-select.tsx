import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { field } from "@/components/ui/field";

// 用浏览器自带的下拉框：手机上会调出系统原生的选择器，比自绘的更顺手。
// quiet 是工具栏里用的样子：看起来就是一行文字，点开才选，不占地方。
// 要把整个下拉框（连同小箭头）藏起来，用 wrapperClassName 加 hidden 一类的类名：小箭头是绝对定位的，
// 只给下拉框加的话，外面这层还在，箭头也还画在原处。
export function NativeSelect({
  className,
  wrapperClassName,
  quiet = false,
  ...props
}: React.ComponentProps<"select"> & { quiet?: boolean; wrapperClassName?: string }) {
  return (
    <div className={cn("relative", wrapperClassName)}>
      <select
        className={cn(
          "h-10 w-full appearance-none rounded-xl pr-9 pl-3.5 text-base md:text-sm",
          field,
          quiet &&
            "h-9 w-auto rounded-full border-transparent bg-transparent pr-8 pl-3 text-sm text-muted-foreground hover:bg-muted/70 hover:text-foreground pointer-coarse:min-h-10",
          className,
        )}
        {...props}
      />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}
