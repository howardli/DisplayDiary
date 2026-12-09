"use client";

// 只填一个邮箱的两个表单（注册、找回密码）共用的一个：提交之后换成“邮件已经发出”的那一块，底下能重新发送。
import { useActionState, useState, type ReactNode } from "react";
import { EMAIL_MAX } from "@/lib/auth/model";
import type { MailSentState } from "@/lib/auth/types";
import { AuthField, AuthInput, AuthLink, FormError, SubmitButton } from "./form-bits";

/** 要等一会儿的表单提交之后回给页面的状态：带着 error，或者带着 sent。 */
export type MailAction = (previous: MailSentState, formData: FormData) => Promise<MailSentState>;

/**
 * action 是提交给谁，submitLabel 是按钮上的字，sentMessage 是发出之后说的话（邮箱显示在它上面一行）。
 * inviteRequired 为真时多一个邀请码的框：环境变量里设了邀请码才要填。
 */
export function EmailForm({
  action,
  submitLabel,
  sentMessage,
  inviteRequired = false,
}: {
  action: MailAction;
  submitLabel: string;
  sentMessage: ReactNode;
  inviteRequired?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {} satisfies MailSentState);
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState("");

  // 已经发出去了：说一声，留一个重新发送的按钮（填过的内容藏在表单里，不用再填一遍）
  if (state.sent) {
    return (
      <div className="flex flex-col gap-5">
        <p role="status" className="rounded-2xl bg-muted/60 p-4 text-left text-sm leading-relaxed">
          <span className="mb-1 block truncate font-medium text-foreground">
            {email.trim().toLowerCase()}
          </span>
          {sentMessage}
        </p>
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="email" value={email} />
          {inviteRequired && <input type="hidden" name="invite" value={invite} />}
          <SubmitButton pending={pending} variant="outline">
            重新发送
          </SubmitButton>
          <AuthLink href="/login">返回登录</AuthLink>
        </form>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <AuthField id="email" label="邮箱">
        <AuthInput
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={EMAIL_MAX}
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </AuthField>
      {inviteRequired && (
        <AuthField id="invite" label="邀请码">
          <AuthInput
            id="invite"
            name="invite"
            autoComplete="off"
            required
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
          />
        </AuthField>
      )}

      {state.error && <FormError>{state.error}</FormError>}

      <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      <AuthLink href="/login">返回登录</AuthLink>
    </form>
  );
}
