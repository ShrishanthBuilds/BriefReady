import { NextResponse } from "next/server";
import {
  applyPublicSecurityHeaders,
  CLIENT_SESSION_COOKIE,
  exchangeClientLinkToken,
} from "@/lib/client-links";
import { config } from "@/lib/config";
import { hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const ip = extractTrustedClientIp(request);
  const store = new PrismaRateLimitStore(prisma);

  const [ipLimit, tokenLimit] = await Promise.all([
    checkRateLimit(
      store,
      { scope: "client:exchange:ip", windowMs: 15 * 60 * 1000, maxRequests: 60 },
      ip
    ),
    checkRateLimit(
      store,
      {
        scope: "client:exchange:token",
        windowMs: 15 * 60 * 1000,
        maxRequests: 30,
      },
      hashToken(token)
    ),
  ]);

  if (!ipLimit.allowed || !tokenLimit.allowed) {
    return applyPublicSecurityHeaders(
      new NextResponse("Too many requests. Please try again later.", {
        status: 429,
        headers: { "content-type": "text/plain; charset=utf-8" },
      })
    );
  }

  const exchanged = await exchangeClientLinkToken(prisma, token);
  if (!exchanged.ok) {
    const status = exchanged.reason === "INVALID_TOKEN" ? 404 : 410;
    return applyPublicSecurityHeaders(
      new NextResponse(
        `This client link is unavailable (${exchanged.reason.toLowerCase()}). Please ask your freelancer for a new link.`,
        { status, headers: { "content-type": "text/plain; charset=utf-8" } }
      )
    );
  }

  const redirectRes = NextResponse.redirect(
    new URL("/c/session", config.appUrl),
    302
  );
  redirectRes.cookies.set({
    name: CLIENT_SESSION_COOKIE,
    value: exchanged.rawSessionToken,
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
    expires: exchanged.session.expiresAt,
  });
  redirectRes.cookies.set({
    name: "briefready_client_csrf",
    value: exchanged.rawCsrfToken,
    httpOnly: false,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
    expires: exchanged.session.expiresAt,
  });

  return applyPublicSecurityHeaders(redirectRes);
}
