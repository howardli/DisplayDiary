// 服务器改动操作统一的返回值：做成时带着结果（ok: true），没做成时带着一句给用户看的话（ok: false, error）。
// 盒子、类别、模板、分享等模块的 mutations.ts 和 actions.ts 共用。

export type ActionFail = { ok: false; error: string };

export type ActionResult<T extends object | void = void> =
  | (T extends void ? { ok: true } : { ok: true } & T)
  | ActionFail;

/** 构造一条“没做成”的结果。 */
export const fail = (error: string): ActionFail => ({ ok: false, error });
