"use client";

// 新密码和确认密码两个框，还有“两遍写得一样才交给服务器”的那一层。设密码的页面和账号页改密码时用。
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/model";
import { Input } from "@/components/ui/input";
import { AuthField } from "./form-bits";

export function NewPasswordFields() {
  return (
    <>
      <AuthField id="password" label="新密码">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          // 至少八位、至多一百二十八位：和服务器上的检查是同一份常量
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          required
          className="rounded-full"
        />
      </AuthField>
      <AuthField id="confirm" label="确认密码">
        <Input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          required
          className="rounded-full"
        />
      </AuthField>
    </>
  );
}

/**
 * 包在服务器操作外面，给 useActionState 用：两遍密码不一样就把这句话回给表单，不交给服务器；
 * 一样就把确认的那一遍去掉再交上去（服务器只认 password）。
 */
export function withMatchingPasswords<T extends { error?: string }>(
  action: (previous: T, formData: FormData) => Promise<T>,
) {
  return async (previous: T, formData: FormData): Promise<T> => {
    if (formData.get("password") !== formData.get("confirm")) {
      // 回给表单的只有这一句话。T 里多出来的只会是 sent、saved 这些表示“做成了”的标记，这时候都不该有
      return { error: "两次输入的密码不一样" } as T;
    }
    formData.delete("confirm");
    return action(previous, formData);
  };
}
