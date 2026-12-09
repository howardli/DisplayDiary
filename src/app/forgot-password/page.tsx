import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { EmailForm } from "@/components/auth/email-form";
import { requestPasswordReset } from "@/lib/auth/actions";

export const metadata: Metadata = {
  title: "找回密码",
};

// 找回密码：填注册用的邮箱，收一封带链接的邮件，点开重设密码。
export default function ForgotPasswordPage() {
  return (
    <AuthShell heading="找回密码">
      <EmailForm
        action={requestPasswordReset}
        submitLabel="发送邮件"
        sentMessage="如果它注册过，我们已经发了重设密码的邮件。没收到的话看看垃圾箱，或者看看地址有没有写对。"
      />
    </AuthShell>
  );
}
