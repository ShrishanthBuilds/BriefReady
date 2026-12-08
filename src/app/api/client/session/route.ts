import { NextResponse } from "next/server";
import {
  applyPublicSecurityHeaders,
  getClientRequestSession,
} from "@/lib/client-links";
import { prisma } from "@/lib/db";
import { getFilteredQuestionsForProject } from "@/lib/questions";

export async function GET() {
  const ctx = await getClientRequestSession(prisma);
  if (!ctx) {
    return applyPublicSecurityHeaders(
      NextResponse.json(
        { error: "Session expired or invalid." },
        { status: 401 }
      )
    );
  }

  const { link, project } = ctx;
  const filtered = await getFilteredQuestionsForProject(prisma, project.id);

  // Client's own previous non-withdrawn answers (only safe fields, never internal analysis)
  const previousAnswers = await prisma.answer.findMany({
    where: {
      projectId: project.id,
      isCurrent: true,
      withdrawnAt: null,
    },
    include: {
      question: {
        select: { id: true, text: true, questionType: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return applyPublicSecurityHeaders(
    NextResponse.json({
      project: {
        id: project.id,
        title: project.title,
        publicSummaryApproved: project.publicSummaryApproved,
      },
      linkState: link.state,
      ratingGatePassed: filtered?.ratingGatePassed ?? false,
      rating: filtered?.rating ?? null,
      questions: filtered?.questions ?? [],
      overflowCount: filtered?.overflowCount ?? 0,
      previousAnswers: previousAnswers.map((a) => ({
        answerId: a.id,
        questionId: a.questionId,
        questionText: a.question.text,
        answerType: a.answerType,
        text: a.text,
        budgetCurrency: a.budgetCurrency,
        version: a.version,
      })),
    })
  );
}
