import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import { AIAnalysisError } from "@/lib/ai/provider";
import { systemClock } from "@/lib/clock";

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

  try {
    const analysis = await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: false,
    });
    return NextResponse.json({ analysis }, { status: 201 });
  } catch (err) {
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

  const target = await prisma.analysis.findFirst({
    where: { id: parsed.data.analysisId, projectId: project.id },
  });
  if (!target) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  if (target.status !== "PENDING_REVIEW") {
    return NextResponse.json(
      { error: `Cannot ${parsed.data.action} an analysis in status ${target.status}.` },
      { status: 409 }
    );
  }

  const now = systemClock.now();

  if (parsed.data.action === "reject") {
    const rejected = await prisma.analysis.update({
      where: { id: target.id },
      data: { status: "REJECTED", rejectedAt: now },
    });
    return NextResponse.json({ analysis: rejected });
  }

  const accepted = await prisma.$transaction(async (tx) => {
    await tx.analysis.updateMany({
      where: { projectId: project.id, status: "ACTIVE" },
      data: { status: "SUPERSEDED" },
    });

    const updated = await tx.analysis.update({
      where: { id: target.id },
      data: { status: "ACTIVE", acceptedAt: now },
    });

    const openEssentialCount = await tx.clarificationQuestion.count({
      where: {
        projectId: project.id,
        essential: true,
        answers: { none: { isCurrent: true, withdrawnAt: null } },
      },
    });

    await tx.project.update({
      where: { id: project.id },
      data: {
        status:
          openEssentialCount > 0 ? "AWAITING_CLIENT_CLARIFICATION" : "DRAFT",
      },
    });

    return updated;
  });

  return NextResponse.json({ analysis: accepted });
}
