import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/session";

/** Everything is private except the login page and the cron endpoint (which checks CRON_SECRET itself). */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/api/cron/")) return NextResponse.next();

  if (isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Only build assets and the app icons/manifest are public (the manifest has no data; installs need it).
  matcher: ["/((?!_next/static/|icon\\.svg$|apple-icon\\.png$|manifest\\.webmanifest$|icons/).*)"],
};
