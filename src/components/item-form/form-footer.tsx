"use client";

// 表单底下的两样：出错时的一条说明（登录过期时带着“去重新登录”），和浮在页面底部的保存那一排。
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

/** 保存那一排左边的那句话：有事要说时说事，没事时说存好了放进哪个盒子。 */
function statusText({
  choosing,
  pickFirst,
  uploading,
  hasFieldErrors,
  box,
}: {
  choosing: boolean;
  pickFirst: boolean;
  uploading: boolean;
  hasFieldErrors: boolean;
  box: string | undefined;
}): string {
  if (choosing) return "先选一个版本";
  if (pickFirst) return "先选一个，或者点“新建”自己填";
  if (uploading) return "照片还在上传…";
  if (hasFieldErrors) return "有没填好的地方，请看标出来的字段";
  return box ? `放进「${box}」` : "";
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
  box,
}: {
  // 还在挑版本：保存按钮先收起来，它这时候是灰的，留着会把“先选一个版本”挤出屏幕
  choosing: boolean;
  // 一开头只出标题的，还没选中、也没点“新建”自己填（见 form-layout.ts 的 pickFirst）：和挑版本一样，先选了才能保存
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
  // 这一件要放进哪个盒子。新录的藏品带着进来的那个盒子，表单里还能换
  box?: string;
}) {
  // 挑版本、还没选也没点“新建”：都先不能保存
  const waiting = choosing || pickFirst;
  // 要紧的话（先选一个、还在传、有错）手机上也留着；“放进哪个盒子”只是交代一句，手机上地方紧，不给它留
  const important = waiting || uploading || hasFieldErrors;
  return (
    // 手机上贴着屏幕底边，给 Home 横条留出位置；电脑上浮在离底边一点的地方
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 flex justify-center bg-gradient-to-t from-background via-background/85 to-transparent px-3 pt-8 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:bottom-5 sm:bg-none sm:p-0">
      <div
        className={cn(
          "pointer-events-auto flex w-auto items-center gap-1.5 rounded-full border border-border/80 bg-popover py-1.5 pr-1.5 pl-4 shadow-pop inset-shadow-[0_1px_0_var(--rim)] backdrop-blur-md",
          continueHref ? "max-w-[min(100%,37rem)]" : "max-w-[min(100%,26rem)]",
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[13px] text-muted-foreground",
            // 只是交代放进哪个盒子时，手机上藏起来（给读屏软件留着）
            !important && "max-sm:sr-only max-sm:flex-none",
          )}
        >
          {statusText({ choosing, pickFirst, uploading, hasFieldErrors, box })}
        </span>
        {/* 还在挑版本时先收起来：它这时候是灰的，留着会把“先选一个版本”挤出屏幕 */}
        {continueHref && !waiting && (
          <Button
            type="submit"
            name="then"
            value="again"
            variant="outline"
            className={cn("shrink-0", // 手机上只留一个“再”字，地方才够
              "max-sm:px-3")}
          >
            {continueLabel}
          </Button>
        )}
        <Button type="button" variant="ghost" asChild className={cn("shrink-0", "max-sm:px-2.5")}>
          <Link href={cancelHref}>取消</Link>
        </Button>
        <Button
          type="submit"
          size="lg"
          className={cn("shrink-0 pl-5", "max-sm:px-4")}
          disabled={pending || uploading || waiting}
        >
          {pending && <Loader2Icon className="animate-spin" />}
          {editing ? "保存修改" : "保存"}
        </Button>
      </div>
    </div>
  );
}
