import { Loader2Icon } from "lucide-react";

/**
 * 带着条码进表单时，服务器要先去找它对应的东西。
 * 第一次见到的书要去豆瓣问一下，要等几秒，这里先说一声在干什么。
 */
export function LookingUpCode({ code }: { code: string }) {
  return (
    <div aria-busy="true" className="flex flex-col items-center gap-3 py-24 text-center">
      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
      <p className="font-serif text-xl">正在查 {code}</p>
      <p className="text-sm leading-relaxed text-muted-foreground">
        第一次见到的书要去豆瓣问一下，要等几秒。
      </p>
    </div>
  );
}
