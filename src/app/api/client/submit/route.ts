import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { verifyOriginHeader } from "@/lib/auth";
import {
  applyPublicSecurityHeaders,
  CLIENT_CSRF_HEADER,
  getClientRequestSession,
  recordIdempotentClientSubmission,
} from "@/lib/client-links";
import { constantTimeEqual, hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  getFilteredQuestionsForProject,
  QuestionPolicyError,
  submitQuestionResponses,
} from "@/lib/questions";
import {
  autoAcceptAnalysisIfSafe,
  runLockedReanalysis,
} from "@/lib/reanalysis";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

const submitSchema = z.object({
  submissionId: z.string().min(8).max(120),
  items: z
    .array(
      z.object({
        questionId: z.string().min(1),
        action: z.enum(["text", "not_sure", "you_decide", "skip"]),
        text: z.string().nullable().optional(),
        budgetCurrency: z.string().max(10).nullable().optional(),
      })
    )
    .min(1),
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

  const ip = extractTrustedClientIp(request);
  const rlStore = new PrismaRateLimitStore(prisma);
  const rl = await checkRateLimit(
    rlStore,
    { scope: "client:submit", windowMs: 60_000, maxRequests: 20 },
    `${ctx.link.id}:${ip}`
  );
  if (!rl.allowed) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Too many submissions." }, { status: 429 })
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return applyPublicSecurityHeaders(
      NextResponse.json(
        { error: "Submission cannot be empty or invalid." },
        { status: 400 }
      )
    );
  }

  // Idempotency check BEFORE mutating answers so duplicate retries return original result
  const existing = await prisma.clientSubmission.findUnique({
    where: {
      clientLinkId_submissionId: {
        clientLinkId: ctx.link.id,
        submissionId: parsed.data.submissionId,
      },
    },
  });
  if (existing) {
    return applyPublicSecurityHeaders(
      NextResponse.json(existing.resultJson as Record<string, unknown>)
    );
  }

  try {
    const saved = await submitQuestionResponses(prisma, {
      projectId: ctx.project.id,
      answerSource: "client_link",
      items: parsed.data.items,
    });

    const remaining = await getFilteredQuestionsForProject(
      prisma,
      ctx.project.id
    );

    const resultPayload = {
      ok: true,
      savedCount: saved.length,
      remainingCount: remaining?.questions.length ?? 0,
      message:
        "Thank you! Your responses have been saved and your freelancer will review them.",
    };

    await recordIdempotentClientSubmission(prisma, {
      clientLinkId: ctx.link.id,
      projectId: ctx.project.id,
      recipientUserId: ctx.project.ownerId,
      submissionId: parsed.data.submissionId,
      notificationMessage: `Client submitted answers via link for "${ctx.project.title || "Untitled project"}".`,
      resultJson: resultPayload,
    });

    // Automatically fold the new answers into a fresh analysis after the
    // response is sent. Safe analyses are accepted without manual review.
    const projectId = ctx.project.id;
    after(async () => {
      try {
        const analysisCount = await prisma.analysis.count({
          where: { projectId },
        });
        if (analysisCount === 0) return;

        const analysis = await runLockedReanalysis(prisma, {
          projectId,
          lockOwnerId: `client-submit-${crypto.randomUUID()}`,
        });
        await autoAcceptAnalysisIfSafe(prisma, {
          projectId,
          analysisId: analysis.id,
        });
      } catch (err) {
        console.error("Auto re-analysis after client submission failed:", err);
      }
    });

    return applyPublicSecurityHeaders(NextResponse.json(resultPayload));
  } catch (err) {
    if (err instanceof QuestionPolicyError) {
      return applyPublicSecurityHeaders(
        NextResponse.json({ error: err.message }, { status: err.statusCode })
      );
    }
    return applyPublicSecurityHeaders(
      NextResponse.json(
        { error: "Failed to save submission." },
        { status: 500 }
      )
    );
  }
}
