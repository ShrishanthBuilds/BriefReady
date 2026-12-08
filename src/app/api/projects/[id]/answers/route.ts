import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { QuestionPolicyError, submitQuestionResponses } from "@/lib/questions";

const submitAnswersSchema = z.object({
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

export async function POST(
  request: Request,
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
    include: {
      clientLinks: {
        where: { revokedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const activeLink = project.clientLinks[0];
  if (
    activeLink &&
    (activeLink.state === "LOCKED_ANALYSIS" ||
      activeLink.state === "HELD_FOR_REVIEW")
  ) {
    return NextResponse.json(
      { error: "Your answers are being reviewed, you can't edit right now." },
      { status: 423 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = submitAnswersSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid answer submission.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const isFreelancer = project.ownerId === auth.user.id;
  const answerSource = isFreelancer ? "entered_by_freelancer" : "client_link";

  try {
    const createdAnswers = await submitQuestionResponses(prisma, {
      projectId: project.id,
      answerSource,
      items: parsed.data.items,
    });

    if (!isFreelancer && createdAnswers.length > 0) {
      await prisma.notification.create({
        data: {
          recipientUserId: project.ownerId,
          projectId: project.id,
          type: "CLIENT_ANSWERS_SUBMITTED",
          message: `Client submitted ${createdAnswers.length} clarification answer(s) for "${project.title || "Untitled project"}".`,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      savedCount: createdAnswers.length,
    });
  } catch (err) {
    if (err instanceof QuestionPolicyError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Failed to save answers." },
      { status: 500 }
    );
  }
}
