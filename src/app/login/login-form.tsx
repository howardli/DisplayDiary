"use client";

import { useActionState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, type LoginState } from "@/lib/auth/actions";

export function LoginForm({
  next,
  passwordConfigured,
}: {
  next: string;
  passwordConfigured: boolean;
}) {
  const [state, formAction, pending] = useActionState(login, {} satisfies LoginState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />

      {!passwordConfigured && (
        <p className="rounded-2xl bg-destructive/10 p-3 text-sm leading-relaxed text-destructive">
          还没有设置登录密码。请参照 README 生成密码哈希，填进 .env
          后重启。
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="password" className="justify-center text-muted-foreground">
          密码
        </Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          className="rounded-full text-center tracking-[0.5em]"
        />
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending || !passwordConfigured} className="mt-2">
        {pending && <Loader2Icon className="animate-spin" />}
        登录
      </Button>
    </form>
  );
}
