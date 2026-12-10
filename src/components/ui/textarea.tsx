import * as React from "react"
import { cn } from "cn"
import { field } from "./field"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // 内容多了自己长高（field-sizing），所以右下角那个拖动的把手用不着；不支持自己长高的浏览器里留着它，还能手动拉大
        "flex field-sizing-content min-h-20 w-full rounded-xl px-3.5 py-2.5 text-base md:text-sm [@supports(field-sizing:content)]:resize-none",
        field,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
