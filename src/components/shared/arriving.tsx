"use client";

// 页面内容外面那一层（见 page-bits.tsx 的 PageContent）：占位换成内容的那一刻，内容从下面浮上来，只浮这一次。
import { useEffect, useRef, type AnimationEvent, type ReactNode } from "react";

/**
 * 这一层包在 Suspense 外面，动画（globals.css 里 .arrival 那段）加在换上来的 main 上，不另包一层：
 * 包在 Suspense 里面的话，内容在服务器上还没画完就先送出去一层，等里面出了错、改成浏览器自己画
 * （打开一件已经删掉的藏品就是这样），那半截就永远留在文档的暗处，收不回来。
 * 动画靠 CSS 认“这一层下面出现了不是占位的 main”开始播，不靠客户端脚本：流式送来的内容是浏览器照着行内脚本
 * 换上去的，那一刻人已经看见了，等 React 接管以后再播就晚了，会先闪一下没动画的样子。
 *
 * 播完就给自己记上“到过了”（.arrived）：页内跳转以后上一个页面还留在文档里，只是藏起来（display: none）；
 * 后退、再进去时它重新露面，CSS 动画会从头重播。看过的页面不该再浮一遍，所以只浮第一次。
 */
export function Arriving({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    const arrive = () => layer.classList.add("arrived");

    // 机器慢的时候 React 挂上来之前动画就已经播完了，收不到 animationend。内容已经画出来、又没有在播的动画，
    // 就是播完了（系统里关了动画的人也是这样）：不用等。还藏在暗处的要等，露面那一刻才开播
    const content = layer.querySelector(":scope > main:not([aria-busy='true'])");
    if (content && content.getClientRects().length > 0 && content.getAnimations().length === 0) arrive();

    // 播到一半就跳去了别的页：内容被藏起来，动画断了，animationend 不会再有。同样算看过，回来时不再浮一遍。
    // React 没有这个事件的写法，所以直接听 DOM 的
    layer.addEventListener("animationcancel", (event) => {
      if (event.animationName === "arrive-fade") arrive();
    });
  }, []);

  return (
    <div
      ref={ref}
      className="arrival"
      // 里面卡片、照片各自的动画播完了也会冒到这儿来，只认浮上来那一段
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        if (event.animationName === "arrive-fade") event.currentTarget.classList.add("arrived");
      }}
    >
      {children}
    </div>
  );
}
