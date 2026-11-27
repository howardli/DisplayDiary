import * as React from "react"
import { cn } from "cn"
import { field } from "./field"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-xl px-3.5 py-2 text-base file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground md:text-sm",
        field,
        className
      )}
      {...props}
    />
  )
}

export { Input }
