import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  buildAuthCookieOptions,
  logoutSession,
  resolveUserSession,
  verifyOriginHeader,
  verifySessionCsrf,
} from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function POST(request: Request) {
  if (!verifyOriginHeader(request)) {
    return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  const auth = await resolveUserSession(prisma, rawToken);
  if (!auth || !rawToken) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (!verifySessionCsrf(request, auth.session.csrfTokenHash)) {
    return NextResponse.json({ error: "Invalid CSRF token." }, { status: 403 });
  }

  await logoutSession(prisma, rawToken);

  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set({
    ...buildAuthCookieOptions(new Date(0)),
    value: "",
    maxAge: 0,
  });
  return response;
}
