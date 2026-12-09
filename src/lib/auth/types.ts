// 帐号这边交给别处用的类型：登录状态，和几个表单提交之后服务器回给页面的状态。只有类型，浏览器也能加载。

/** 一次登录：cookie 里那个令牌的哈希（会话的编号）、是谁、邮箱是什么。 */
export interface Session {
  sessionId: string;
  userId: string;
  email: string;
}

export interface LoginState {
  error?: string;
}

/** 注册和找回密码提交之后：sent 表示邮件已经发出了（页面上照常这样说，见 actions.ts）。 */
export interface MailSentState {
  error?: string;
  sent?: true;
}

export interface SetPasswordState {
  error?: string;
}

export interface AccountState {
  error?: string;
  // 密码改好了
  saved?: true;
}
