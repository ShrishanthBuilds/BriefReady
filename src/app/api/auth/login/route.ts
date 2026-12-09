import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  AUTH_COOKIE_NAME,
  AuthError,
  buildAuthCookieOptions,
  loginUser,
} from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().min(1).max(255),
  password: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  try {
    const ip = extractTrustedClientIp(request);
    const rateStore = new PrismaRateLimitStore(prisma);
    const rl = await checkRateLimit(
      rateStore,
      { scope: "auth:login", windowMs: 15 * 60 * 1000, maxRequests: 15 },
      ip
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please try again later." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const previousRawToken = cookieStore.get(AUTH_COOKIE_NAME)?.value ?? null;

    const { user, rawToken, rawCsrfToken, session } = await loginUser(prisma, {
      email: parsed.data.email,
      password: parsed.data.password,
      previousRawToken,
    });

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
        csrfToken: rawCsrfToken,
      },
      { status: 200 }
    );
    response.cookies.set({
      ...buildAuthCookieOptions(session.expiresAt),
      value: rawToken,
    });
    return response;
  } catch (err) {
    if (err instanceof AuthError && err.code === "INVALID_CREDENTIALS") {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    return NextResponse.json({ error: "Login failed." }, { status: 500 });
  }
}
