"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { InfoIcon, OctagonXIcon } from "lucide-react"

// shadcn 生成的 sonner 里只留下项目用到的两种图标：应用里只弹普通的提示和出错这两种（见 item-form/saved-notice.tsx、boxes/use-arranging.ts）。

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        info: <InfoIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          // 一圈细线、和弹窗一样圆的角、和别的浮层一样的影子
          "--normal-border": "color-mix(in oklch, var(--foreground) 10%, transparent)",
          "--border-radius": "calc(var(--radius) * 1.8)",
        } as React.CSSProperties
      }
      toastOptions={{
        style: { boxShadow: "var(--shadow-pop), inset 0 1px 0 0 var(--rim)" },
      }}
      {...props}
    />
  )
}

export { Toaster }
