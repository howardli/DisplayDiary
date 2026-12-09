// 帐号这几个表单共用的小件：一个输入框连它的标签、报错的那句话、提交按钮、表单底下的链接。

import type { ComponentProps, ReactNode } from "react";
import { Loader2Icon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** 一个输入框连它上面的标签。children 是输入框自己，它的 id 要和这里的 id 一样，标签才点得到它。 */
export function AuthField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-left">
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

/** 帐号这几个表单里的输入框：圆角的，和这里其它东西一个样子。 */
export function AuthInput({ className, ...props }: ComponentProps<typeof Input>) {
  return <Input className={cn("rounded-full", className)} {...props} />;
}

/** 服务器回话里带着 error 时显示的那一句。 */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-left text-sm leading-relaxed text-destructive">
      {children}
    </p>
  );
}

export function SubmitButton({
  pending,
  variant = "default",
  children,
}: {
  pending: boolean;
  variant?: "default" | "outline";
  children: ReactNode;
}) {
  return (
    <Button type="submit" size="lg" variant={variant} disabled={pending} className="mt-1">
      {pending && <Loader2Icon className="animate-spin" />}
      {children}
    </Button>
  );
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-full text-muted-foreground underline-offset-4 outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </Link>
  );
}
