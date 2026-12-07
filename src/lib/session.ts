import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "resumeats_session";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type BrowserSession = { token: string; ownerId: string; isNew: boolean };

// This is an anonymous browser session, not a user account or cross-device login.
// The database stores only a SHA-256 hash of the random 256-bit cookie value.
export function getBrowserSession(req: NextRequest): BrowserSession {
  const cookie = req.cookies.get(COOKIE_NAME)?.value;
  const isNew = !cookie || !TOKEN_PATTERN.test(cookie);
  const token = isNew ? randomBytes(32).toString("base64url") : cookie;
  return {
    token,
    ownerId: createHash("sha256").update(token).digest("hex"),
    isNew,
  };
}

export function withBrowserSession<T extends NextResponse>(response: T, req: NextRequest, session: BrowserSession): T {
  response.headers.set("Cache-Control", "private, no-store");
  if (session.isNew) {
    const secure = process.env.VERCEL === "1" || req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
    response.cookies.set(COOKIE_NAME, session.token, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}
