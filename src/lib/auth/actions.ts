"use server";

// 登录的服务器操作：登录、退出。登录页的表单和页眉上的按钮调用。只能在服务器端使用。
import { redirect } from "next/navigation";
import { verifyPassword } from "./password.ts";
import { safeNextPath } from "./safe-redirect.ts";
import { createSession, destroySession } from "./session.ts";

export interface LoginState {
  error?: string;
}

const WINDOW_MS = 60_000;
const MAX_FAILURES = 10;
let failures: number[] = [];

// 进程内的简单限流：一分钟内密码错太多次，就暂时不接受登录尝试。
function tooManyFailures() {
  const now = Date.now();
  failures = failures.filter((time) => now - time < WINDOW_MS);
  return failures.length >= MAX_FAILURES;
}

export async function login(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (tooManyFailures()) {
    return { error: "尝试次数太多，请一分钟后再试" };
  }

  const password = String(formData.get("password") ?? "");
  if (!(await verifyPassword(password, process.env.APP_PASSWORD_HASH))) {
    failures.push(Date.now());
    return { error: "密码不对" };
  }

  failures = [];
  await createSession();
  redirect(safeNextPath(formData.get("next")));
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}
