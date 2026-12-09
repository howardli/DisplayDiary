// 帐号的几条规矩和它们的上限：邮箱怎么收拾、密码要满足什么、邮件里的链接多久失效，还有几句各处共用的话。
// 浏览器和服务器都用它：输入框的长度限制和服务器上的检查是同一份常量。

/** 邮箱最长 254 位，这是邮箱本身的规矩。 */
export const EMAIL_MAX = 254;

/** 邮箱去掉首尾的空白、转成小写：邮箱不分大小写，存和找之前都先这样收拾一遍。 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** 看着像一个邮箱：前面一段，一个 @，后面是带点的域名。不求全对，挡住明显的乱填。 */
export function isEmail(value: string): boolean {
  return value.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

// 最常见的那几十个密码。只列够长的：短于下限的本来就不收
const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "qwertyuiop",
  "1q2w3e4r",
  "1qaz2wsx",
  "iloveyou",
  "iloveyou1",
  "sunshine",
  "princess",
  "football",
  "baseball",
  "superman",
  "batman",
  "trustno1",
  "welcome1",
  "abc12345",
  "11111111",
  "00000000",
]);

/**
 * 新密码哪里不行，交回那句话；行就交回 null。
 * email 是这个人的邮箱：密码不能和它一样，也不能就是 @ 前面那一段。
 * 不强制大小写、数字、符号，只看长度、是不是太常见。
 */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < PASSWORD_MIN) return `密码至少 ${PASSWORD_MIN} 位`;
  if (password.length > PASSWORD_MAX) return `密码最多 ${PASSWORD_MAX} 位`;

  const lowered = password.toLowerCase();
  // 走到这儿密码已经够长了，所以 @ 前面那一段太短的根本等不上，不用另外判断
  const local = email.slice(0, email.indexOf("@"));
  if ((email.length > 0 && lowered === email) || lowered === local) {
    return "密码不能和邮箱一样";
  }
  return COMMON_PASSWORDS.has(lowered) ? "这个密码太常见了，换一个" : null;
}

/** 邮件里的令牌拿来做什么：注册之后设密码，忘了密码之后重设密码。 */
export type TokenPurpose = "signup" | "reset";

// 这两种链接各多久失效，单位是分钟
export const TOKEN_TTL_MINUTES: Record<TokenPurpose, number> = {
  signup: 24 * 60,
  reset: 30,
};

/** 登录状态过期时回给界面的那句话。各处的服务器操作没登录时用它回话。 */
export const EXPIRED = "登录状态已过期，请重新登录";

/** 登录没通过时只有这一句：不说邮箱没注册还是密码不对，也不让人试出哪些邮箱注册过。 */
export const LOGIN_ERROR = "邮箱或密码不对";

/** 邮件里的链接用不了时的话：可能过期了，可能已经用过一次了。 */
export const LINK_EXPIRED =
  "这个链接用不了：它只能用一次，过一阵会失效。请重新申请一次。";
