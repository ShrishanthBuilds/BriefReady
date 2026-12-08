import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyOriginHeader } from "@/lib/auth";
import {
  applyPublicSecurityHeaders,
  CLIENT_CSRF_HEADER,
  getClientRequestSession,
} from "@/lib/client-links";
import { constantTimeEqual, hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { withdrawClientAnswer } from "@/lib/reanalysis";

const withdrawSchema = z.object({
  answerId: z.string().min(1),
  reason: z.string().max(500).optional(),
});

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

  const body = await request.json().catch(() => null);
  const parsed = withdrawSchema.safeParse(body);
  if (!parsed.success) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Invalid answerId." }, { status: 400 })
    );
  }

  await withdrawClientAnswer(prisma, {
    projectId: ctx.project.id,
    answerId: parsed.data.answerId,
    reason: parsed.data.reason,
  });

  return applyPublicSecurityHeaders(NextResponse.json({ ok: true }));
}
