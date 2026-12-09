import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { SHARE_PREFIX } from "@/lib/shares/links";

// 不用登录就能打开的页面：登录、注册、找回密码，按邮件里的链接设密码的那一页，
// 和分享出去的藏品（src/app/s/[token]，带着令牌，令牌对不对由那一页自己去认）。
const PUBLIC_PATHS = new Set(["/login", "/register", "/forgot-password", "/set-password"]);

// 乐观检查：没有登录 cookie 就直接跳到登录页，省得先渲染一遍再跳。
// 真正的校验在每个页面、服务器操作和接口里各自做，这里不负责。
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith(SHARE_PREFIX) ||
    request.cookies.has(SESSION_COOKIE)
  ) {
    return NextResponse.next();
  }

  // 记下原本要去的页面，登录后跳回去。首页本身不用记。
  const login = new URL("/login", request.nextUrl);
  if (pathname !== "/") login.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  // 接口和图片由各自的处理器校验登录；脚本、样式、图标和应用清单不需要登录。
  // 上传接口走这里的话，请求体会先被复制一份缓冲起来，所以必须排除。
  matcher: [
    "/((?!api|_next|media|icons/|icon|favicon\\.ico|apple-touch-icon|manifest\\.webmanifest).*)",
  ],
};
