import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import { AIAnalysisError } from "@/lib/ai/provider";
import { LinkLockedError } from "@/lib/locks";
import {
  autoAcceptAnalysisIfSafe,
  cancelHoldOrRunningAnalysis,
  reviewPendingAnalysis,
  runLockedReanalysis,
} from "@/lib/reanalysis";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const existingCount = await prisma.analysis.count({
    where: { projectId: project.id },
  });

  try {
    const analysis =
      existingCount === 0
        ? await executeInitialAnalysis(prisma, {
            projectId: project.id,
            autoActivateForClientIntake: false,
          })
        : await runLockedReanalysis(prisma, {
            projectId: project.id,
            lockOwnerId: `user-${auth.user.id}-${crypto.randomUUID()}`,
          });

    // Safe analyses (verified evidence, no contradictions) skip the manual review gate
    const autoAccepted = await autoAcceptAnalysisIfSafe(prisma, {
      projectId: project.id,
      analysisId: analysis.id,
    });

    const finalAnalysis = autoAccepted
      ? await prisma.analysis.findUniqueOrThrow({ where: { id: analysis.id } })
      : analysis;

    return NextResponse.json({ analysis: finalAnalysis, autoAccepted }, { status: 201 });
  } catch (err) {
    if (err instanceof LinkLockedError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof AIAnalysisError) {
      return NextResponse.json(
        {
          error: err.message,
          failureCategory: err.category,
          retryCount: err.retryCount,
        },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { error: "AI analysis failed." },
      { status: 500 }
    );
  }
}

const reviewSchema = z.object({
  analysisId: z.string().min(1),
  action: z.enum(["accept", "reject"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review action." }, { status: 400 });
  }

  try {
    const updated = await reviewPendingAnalysis(prisma, {
      projectId: project.id,
      analysisId: parsed.data.analysisId,
      action: parsed.data.action,
    });
    return NextResponse.json({ analysis: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Review failed." },
      { status: 409 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  await cancelHoldOrRunningAnalysis(prisma, project.id);
  return NextResponse.json({ ok: true });
}
