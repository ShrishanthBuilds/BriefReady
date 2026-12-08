import { NextResponse } from "next/server";
import { verifyOriginHeader } from "@/lib/auth";
import {
  applyPublicSecurityHeaders,
  CLIENT_CSRF_HEADER,
  getClientRequestSession,
} from "@/lib/client-links";
import { constantTimeEqual, hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { ratingInputSchema, setProjectRating } from "@/lib/questions";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (!verifyOriginHeader(request)) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Invalid origin." }, { status: 403 })
    );
  }

  const ctx = await getClientRequestSession(prisma);
  if (!ctx) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Unauthorized." }, { status: 401 })
    );
  }

  const csrfToken = request.headers.get(CLIENT_CSRF_HEADER);
  if (
    !csrfToken ||
    !constantTimeEqual(hashToken(csrfToken), ctx.session.csrfTokenHash)
  ) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Invalid CSRF token." }, { status: 403 })
    );
  }

  if (
    ctx.link.state === "LOCKED_ANALYSIS" ||
    ctx.link.state === "HELD_FOR_REVIEW"
  ) {
    return applyPublicSecurityHeaders(
      NextResponse.json(
        { error: "Your answers are being reviewed, you can't edit right now." },
        { status: 423 }
      )
    );
  }
  if (ctx.link.state !== "OPEN") {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "This link is closed." }, { status: 403 })
    );
  }

  const ip = extractTrustedClientIp(request);
  const rlStore = new PrismaRateLimitStore(prisma);
  const rl = await checkRateLimit(
    rlStore,
    { scope: "client:rating", windowMs: 60_000, maxRequests: 20 },
    `${ctx.link.id}:${ip}`
  );
  if (!rl.allowed) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Too many requests." }, { status: 429 })
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = ratingInputSchema.safeParse(body);
  if (!parsed.success) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Invalid rating." }, { status: 400 })
    );
  }

  const updated = await setProjectRating(prisma, {
    projectId: ctx.project.id,
    ratingChoice: parsed.data.ratingChoice,
    clientTechLevel:
      parsed.data.ratingChoice === "numeric"
        ? (parsed.data.clientTechLevel as number)
        : null,
    ratingSource: "client_link",
  });

  return applyPublicSecurityHeaders(
    NextResponse.json({
      rating: {
        ratingChoice: updated.ratingChoice,
        clientTechLevel: updated.clientTechLevel,
        ratingSource: updated.ratingSource,
      },
    })
  );
}
