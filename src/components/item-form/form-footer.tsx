"use client";

// 表单底下的两样：出错时的一条说明（登录状态过期时带着“去重新登录”），和浮在页面底部的保存、取消那一排。
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { cn } from "cn";
import { logout } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

/** 保存失败了，服务器回的一句话。 */
export function FormAlert({ error, sessionExpired }: { error: string; sessionExpired: boolean }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 p-4 text-sm text-destructive"
    >
      <span className="min-w-0 flex-1">{error}</span>
      {sessionExpired && (
        <form action={logout}>
          <Button type="submit" variant="outline" size="sm">
            去重新登录
          </Button>
        </form>
      )}
    </div>
  );
}

/** 保存和取消浮在页面底部，像一颗胶囊，不挡住表单。 */
export function SaveBar({
  choosing,
  pickFirst,
  uploading,
  hasFieldErrors,
  continueHref,
  continueLabel,
  editing,
  pending,
  cancelHref,
}: {
  // 还在挑版本：保存按钮先收起来，它这时候是灰的，留着会把“先选一个版本”挤出屏幕
  choosing: boolean;
  // 自带的模板下还没选中、也没点“新建”自己填（见 form-layout.ts 的 pickFirst）：和挑版本一样，先选了才能保存
  pickFirst: boolean;
  uploading: boolean;
  // 服务器说有字段没填好
  hasFieldErrors: boolean;
  // “保存并再来一个”回到哪里。不给就没有这个按钮
  continueHref?: string;
  continueLabel: string;
  editing: boolean;
  pending: boolean;
  cancelHref: string;
}) {
  // 挑版本、还没选也没点“新建”：都先不能保存
  const waiting = choosing || pickFirst;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-10 flex justify-center px-4">
      <div
        className={cn(
          "pointer-events-auto flex w-auto items-center gap-2 rounded-full border border-border bg-popover/90 py-2 pr-2 pl-5 shadow-[0_18px_44px_-16px_rgba(0,0,0,0.55)] backdrop-blur-md",
          continueHref ? "max-w-[min(100%,36rem)]" : "max-w-[min(100%,28rem)]",
        )}
      >
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
          {choosing
            ? "先选一个版本"
            : pickFirst
              ? "先选一个，或者点“新建”自己填"
              : uploading
                ? "照片还在上传…"
                : hasFieldErrors
                  ? "有必填项没填好，请检查上面标红的字段"
                  : ""}
        </span>
        {/* 还在挑版本时先收起来：它这时候是灰的，留着会把“先选一个版本”挤出屏幕 */}
        {continueHref && !waiting && (
          <Button
            type="submit"
            name="then"
            value="again"
            variant="outline"
            className="shrink-0"
            disabled={pending || uploading}
          >
            {continueLabel}
          </Button>
        )}
        <Button type="button" variant="ghost" asChild className="shrink-0">
          <Link href={cancelHref}>取消</Link>
        </Button>
        <Button
          type="submit"
          className="shrink-0"
          disabled={pending || uploading || waiting}
        >
          {pending && <Loader2Icon className="animate-spin" />}
          {editing ? "保存修改" : "保存"}
        </Button>
      </div>
    </div>
  );
}
