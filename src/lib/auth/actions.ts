"use server";

// 帐号的服务器操作：登录、退出、注册、找回密码、按邮件里的链接设密码、改密码、退出所有设备。
// 登录页、注册页、找回密码页、账号页和表头调用。只能在服务器端使用。
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { MailMessage } from "../mail/mail.ts";
import { getMailer } from "../mail/index.ts";
import {
  existingAccountMail,
  passwordChangedMail,
  resetMail,
  signupMail,
} from "./emails.ts";
import {
  clearLoginFailures,
  clientIp,
  loginLockMinutes,
  noteLoginFailure,
  takeGlobalMail,
  takeLoginAttempt,
  takeMailBudget,
} from "./limits.ts";
import {
  EXPIRED,
  isEmail,
  LINK_EXPIRED,
  LOGIN_ERROR,
  normalizeEmail,
  PASSWORD_MAX,
  passwordProblem,
  TOKEN_TTL_MINUTES,
  type TokenPurpose,
} from "./model.ts";
import {
  activateUser,
  changePasswordHash,
  consumeEmailToken,
  deleteSessions,
  insertPendingUser,
  replaceEmailToken,
  resetPassword,
} from "./mutations.ts";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./password.ts";
import { findEmailToken, findUserByEmail, findUserById } from "./queries.ts";
import { safeNextPath } from "../core/url.ts";
import { asUser, createSession, destroySession, forgetSession } from "./session.ts";
import { hashToken, inviteMatches, newToken } from "./token.ts";
import { throttledMessage } from "./throttle.ts";
import type { AccountState, LoginState, MailSentState, SetPasswordState } from "./types.ts";

/** 表单里一个字段的内容，没填时是空串。 */
const field = (formData: FormData, name: string) => String(formData.get(name) ?? "");

/** 表单里填的邮箱收拾成要存、要找的样子；明显不像邮箱的交回 null。 */
function emailFrom(formData: FormData): string | null {
  const email = normalizeEmail(field(formData, "email"));
  return isEmail(email) ? email : null;
}

/**
 * 发一封邮件。发不出去（服务商一时故障）只记日志：这时要是给页面报错，
 * 找回密码这一步就会“注册过的邮箱报错、没注册过的显示已发出”，等于告诉人哪些邮箱注册过。
 * 日志里只记出错的那句话，不记邮件本身。
 */
async function send(message: MailMessage): Promise<void> {
  try {
    await getMailer().send(message);
  } catch (error) {
    console.error("邮件没有发出去", error instanceof Error ? error.message : error);
  }
}

/**
 * 真的要发信了：先占一次全站的发信额度（见 limits.ts 的 takeGlobalMail），占到了才让 build 把信拿出来、发出去。
 * 占不到交回要等几分钟，发出去是 0。
 * 信放在后面才拿出来，是因为拿出来的过程会换一个新的链接：额度不够、信发不出去的时候，
 * 不该把原来还管用的链接作废掉。
 */
async function mailOut(build: () => Promise<MailMessage>): Promise<number> {
  const refusedFor = await takeGlobalMail();
  if (refusedFor > 0) return refusedFor;
  const message = await build();
  // 真正连 SMTP 发信放在响应之后，不拖慢页面也不通过发信耗时暴露注册状态
  after(() => send(message));
  return 0;
}

/** 换一个新的邮件令牌，交回它（要放进链接里的那个）。库里只存它的哈希。 */
async function issueToken(userId: string, purpose: TokenPurpose): Promise<string> {
  const token = newToken();
  await replaceEmailToken(
    userId,
    purpose,
    hashToken(token),
    new Date(Date.now() + TOKEN_TTL_MINUTES[purpose] * 60_000),
  );
  return token;
}

/** 登录。邮箱或密码不对只有一句话；试得太多先不让试。 */
export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = emailFrom(formData);
  const password = field(formData, "password");
  // 空的、太长的这种明显不是认真填的：不用查库，也不占谁的额度
  if (!email || password.length === 0 || password.length > PASSWORD_MAX) return { error: LOGIN_ERROR };

  // 先过限流再算密码：被拦下的尝试不花时间，也看不出邮箱在不在
  const refusedFor = await takeLoginAttempt(await clientIp());
  if (refusedFor > 0) return { error: throttledMessage(refusedFor) };
  const lockedFor = await loginLockMinutes(email);
  if (lockedFor > 0) return { error: throttledMessage(lockedFor) };

  const user = await findUserByEmail(email);
  // 邮箱没注册、或者还没设密码时，拿 DUMMY_HASH 照样算一遍：和真用户花一样的时间
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!ok || !user) {
    const overFor = await noteLoginFailure(email);
    return { error: overFor > 0 ? throttledMessage(overFor) : LOGIN_ERROR };
  }

  await clearLoginFailures(email);
  await createSession(user.id);
  // 浏览器里缓存的页面全部作废：换一个人在同一个浏览器里登录之后，不能看到上一个人的
  refresh();
  redirect(safeNextPath(formData.get("next")));
}

export async function logout(): Promise<void> {
  await destroySession();
  refresh();
  redirect("/login");
}

/**
 * 注册：只收邮箱。之后页面上永远是同一句“邮件已经发出”，注册过没注册过看起来一样。
 * 没注册过的建一行只有邮箱的用户，发带链接的邮件；注册过但还没设密码的重新发一封；
 * 已经能登录的发一封“你已经有账号了”，不带链接。
 */
export async function signUp(_previous: MailSentState, formData: FormData): Promise<MailSentState> {
  const email = emailFrom(formData);
  if (!email) return { error: "邮箱的格式不对" };

  // 先占发信的额度再核对邀请码：邀请码猜错也占额度，不然它能被无限试
  const refusedFor = await takeMailBudget(await clientIp(), email);
  if (refusedFor > 0) return { error: throttledMessage(refusedFor) };
  if (!inviteMatches(process.env.INVITE_CODE, field(formData, "invite"))) {
    return { error: "邀请码不对" };
  }

  const user = await findUserByEmail(email);
  const notSentFor = user?.passwordHash
    ? await mailOut(async () => existingAccountMail(email))
    : await mailOut(async () => {
        // 同时注册两次也只建得出一行（见 insertPendingUser）
        const account = user ?? (await insertPendingUser(email));
        return signupMail(email, await issueToken(account.id, "signup"));
      });

  return notSentFor > 0 ? { error: throttledMessage(notSentFor) } : { sent: true };
}

/** 找回密码：注册过的发一封带链接的邮件，没注册过什么都不发。页面上两种情况是同一句“邮件已经发出”。 */
export async function requestPasswordReset(
  _previous: MailSentState,
  formData: FormData,
): Promise<MailSentState> {
  const email = emailFrom(formData);
  if (!email) return { error: "邮箱的格式不对" };

  const refusedFor = await takeMailBudget(await clientIp(), email);
  if (refusedFor > 0) return { error: throttledMessage(refusedFor) };

  const user = await findUserByEmail(email);
  if (user) {
    // 占全站额度、换令牌、发信都放到响应之后，避免注册与未注册在响应耗时和边界报错上出现差异
    after(async () => {
      if ((await takeGlobalMail()) > 0) return;
      await send(resetMail(email, await issueToken(user.id, "reset")));
    });
  }
  return { sent: true };
}

/**
 * 按邮件里的链接设密码，注册和找回密码共用。令牌只能用一次（见 consumeEmailToken）。
 * 重设密码之后这个人别的设备上的登录全部作废，当前这个浏览器重新登录。
 */
export async function setPassword(
  _previous: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const tokenHash = hashToken(field(formData, "token"));
  // 先认出这个链接是谁的，不动它：新密码不合规矩的时候链接还得留着，改一改再交一次
  const link = await findEmailToken(tokenHash);
  if (!link) return { error: LINK_EXPIRED };

  const password = field(formData, "password");
  const problem = passwordProblem(password, link.email);
  if (problem) return { error: problem };

  // 合规矩了才占用链接。占不到是同一瞬间别处已经把它用掉了
  if (!(await consumeEmailToken(tokenHash))) return { error: LINK_EXPIRED };

  const passwordHash = await hashPassword(password);
  if (link.signup) {
    // 已经设过密码的不再改：这个链接用过一次了，或者期间走找回密码设好了
    if (!(await activateUser(link.userId, passwordHash))) return { error: LINK_EXPIRED };
  } else {
    await resetPassword(link.userId, passwordHash);
    await deleteSessions(link.userId);
    await clearLoginFailures(link.email);
    await send(passwordChangedMail(link.email));
  }

  await createSession(link.userId);
  refresh();
  redirect("/");
}

/** 登录之后改密码：要填对当前密码。改好之后别的设备上的登录全部作废，只留着现在这一次。 */
export async function changePassword(
  _previous: AccountState,
  formData: FormData,
): Promise<AccountState> {
  return asUser(async (session) => {
    const password = field(formData, "password");
    const problem = passwordProblem(password, session.email);
    if (problem) return { error: problem };

    // 当前密码填错也按邮箱记失败，和登录共用那三份计数：在这儿猜密码并不比在登录页容易
    const lockedFor = await loginLockMinutes(session.email);
    if (lockedFor > 0) return { error: throttledMessage(lockedFor) };
    const user = await findUserById(session.userId);
    if (!user?.passwordHash || !(await verifyPassword(field(formData, "current"), user.passwordHash))) {
      const overFor = await noteLoginFailure(session.email);
      return { error: overFor > 0 ? throttledMessage(overFor) : "当前密码不对" };
    }

    await changePasswordHash(user.id, await hashPassword(password));
    await deleteSessions(user.id, session.sessionId);
    await send(passwordChangedMail(session.email));
    return { saved: true };
  }, { error: EXPIRED });
}

/** 退出所有设备（包括现在这个）：这个人的登录全部作废，回到登录页。 */
export async function signOutEverywhere(): Promise<void> {
  await asUser(async (session) => {
    await deleteSessions(session.userId);
    await forgetSession();
  }, undefined);
  refresh();
  redirect("/login");
}
