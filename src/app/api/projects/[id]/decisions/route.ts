import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { BriefConfirmationError, recordItemDecision, recordItemDecisions } from "@/lib/brief";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";

export async function GET(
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

  const decisions = await prisma.itemDecision.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ decisions });
}

const decisionSchema = z.object({
  requirementStableKey: z.string().min(1),
  decision: z.enum(["accept", "defer", "exclude"]),
  reason: z.string().max(1000).nullable().optional(),
  acknowledgedBlocking: z.boolean().optional(),
  resolutionStatus: z.enum(["open", "resolved"]).nullable().optional(),
  resolutionNote: z.string().max(1000).nullable().optional(),
});

const bulkDecisionSchema = z.object({
  decisions: z.array(decisionSchema).min(1).max(100),
});

export async function POST(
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

  const bulk = bulkDecisionSchema.safeParse(body);
  if (bulk.success) {
    try {
      const decisions = await recordItemDecisions(prisma, {
        projectId: project.id,
        decisions: bulk.data.decisions,
      });
      return NextResponse.json({ decisions, count: decisions.length }, { status: 201 });
    } catch (err) {
      if (err instanceof BriefConfirmationError) {
        return NextResponse.json(
          { error: err.message },
          { status: err.statusCode }
        );
      }
      return NextResponse.json(
        { error: "Failed to save decisions." },
        { status: 500 }
      );
    }
  }

  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid decision." }, { status: 400 });
  }

  try {
    const decision = await recordItemDecision(prisma, {
      projectId: project.id,
      ...parsed.data,
    });
    return NextResponse.json({ decision }, { status: 201 });
  } catch (err) {
    if (err instanceof BriefConfirmationError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Failed to save decision." },
      { status: 500 }
    );
  }
}
