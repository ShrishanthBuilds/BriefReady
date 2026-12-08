import { NextResponse } from "next/server";
import { z } from "zod";
import { buildAuthCookieOptions, registerUser, AuthError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().max(120).optional(),
  role: z.enum(["FREELANCER", "CLIENT"]).optional(),
});

export async function POST(request: Request) {
  try {
    const ip = extractTrustedClientIp(request);
    const rateStore = new PrismaRateLimitStore(prisma);
    const rl = await checkRateLimit(
      rateStore,
      { scope: "auth:register", windowMs: 15 * 60 * 1000, maxRequests: 10 },
      ip
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid registration input", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { user, rawToken, rawCsrfToken, session } = await registerUser(
      prisma,
      parsed.data
    );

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
      { status: 201 }
    );
    response.cookies.set(AUTH_COOKIE_OPTIONS(rawToken, session.expiresAt));
    return response;
  } catch (err) {
    if (err instanceof AuthError && err.code === "EMAIL_TAKEN") {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Registration failed." },
      { status: 500 }
    );
  }
}

function AUTH_COOKIE_OPTIONS(value: string, expiresAt: Date) {
  return {
    ...buildAuthCookieOptions(expiresAt),
    value,
  };
}
