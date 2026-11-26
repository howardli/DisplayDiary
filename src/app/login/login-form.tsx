"use client";

import { useActionState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, type LoginState } from "./actions";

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
        <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          还没有设置登录密码。请参照 README 生成密码哈希，填进 .env
          后重启。
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">密码</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending || !passwordConfigured}>
        {pending && <Loader2Icon className="animate-spin" />}
        登录
      </Button>
    </form>
  );
}
