import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { getFilteredQuestionsForProject } from "@/lib/questions";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await prisma.project.findFirst({
    where: {
      id,
      OR: [{ ownerId: auth.user.id }, { clientId: auth.user.id }],
    },
    select: { id: true, ownerId: true, clientId: true },
  });

  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const filtered = await getFilteredQuestionsForProject(prisma, project.id);
  if (!filtered) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const isFreelancer = project.ownerId === auth.user.id;
  if (!isFreelancer) {
    // Client NEVER receives internal questions or unpermitted technical questions
    return NextResponse.json({
      ratingGatePassed: filtered.ratingGatePassed,
      rating: filtered.rating,
      questions: filtered.questions,
      overflowCount: filtered.overflowCount,
    });
  }

  // Freelancer gets filtered round questions + active/custom internal list with answers & skipped state
  const allQuestions = await prisma.clarificationQuestion.findMany({
    where: {
      projectId: project.id,
      OR: [
        { isCustomFreelancer: true },
        { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
      ],
    },
    orderBy: [{ essential: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
    include: {
      answers: {
        where: { isCurrent: true, withdrawnAt: null },
        take: 1,
      },
    },
  });

  return NextResponse.json({
    ratingGatePassed: filtered.ratingGatePassed,
    rating: filtered.rating,
    roundQuestions: filtered.questions,
    overflowCount: filtered.overflowCount,
    allQuestions: allQuestions.map((q) => ({
      ...q,
      isAnswered: q.answers.length > 0,
      currentAnswer: q.answers[0] ?? null,
    })),
  });
}

const createCustomQuestionSchema = z.object({
  text: z.string().min(1).max(1000),
  technicalLevel: z.enum(["none", "basic", "technical"]).default("none"),
  essential: z.boolean().default(false),
  priority: z.number().int().min(1).max(100).default(25),
  questionType: z.enum(["standard", "budget", "contradiction"]).default("standard"),
  requirementStableKey: z.string().max(120).optional().nullable(),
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
  const parsed = createCustomQuestionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid custom question.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const question = await prisma.clarificationQuestion.create({
    data: {
      projectId: project.id,
      text: parsed.data.text.trim(),
      technicalLevel: parsed.data.technicalLevel,
      essential: parsed.data.essential,
      priority: parsed.data.priority,
      questionType: parsed.data.questionType,
      requirementStableKey: parsed.data.requirementStableKey ?? null,
      isCustomFreelancer: true,
    },
  });

  return NextResponse.json({ question }, { status: 201 });
}
