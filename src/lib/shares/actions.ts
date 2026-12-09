"use server";

// 分享的服务器操作：开始分享一件藏品、关掉分享。详情页上的分享按钮调用（见 src/components/item-detail/share-item-button.tsx）。
// 只能在服务器端使用。
import { EXPIRED } from "../auth/model.ts";
import { inSpace, refreshAll } from "../spaces/guard.ts";
import { startShare, stopShare } from "./mutations.ts";

export interface ShareState {
  // 开始分享之后：链接里的令牌
  token?: string;
  // 关掉了分享
  stopped?: true;
  error?: string;
}

/**
 * 表单里 op=start 是开始分享（已经在分享的不换链接），op=stop 是关掉。
 * 改了以后整体刷新：首页、盒子里和列表里的卡片上要跟着标出“已分享”。
 */
export async function shareItemAction(_previous: ShareState, formData: FormData): Promise<ShareState> {
  return inSpace(async (spaceId) => {
    const id = String(formData.get("id") ?? "");
    let state: ShareState;
    if (formData.get("op") === "stop") {
      await stopShare(spaceId, id);
      state = { stopped: true };
    } else {
      const result = await startShare(spaceId, id);
      state = result.ok ? { token: result.token } : { error: result.error };
    }
    // 没做成（藏品不在了）时什么都没改，不用刷新
    if (!state.error) refreshAll();
    return state;
  }, { error: `${EXPIRED}后再试` });
}
