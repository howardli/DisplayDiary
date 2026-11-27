import * as React from "react"
import { cn } from "cn"
import { field } from "./field"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-20 w-full rounded-xl px-3.5 py-2.5 text-base md:text-sm",
        field,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
