import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import {
  getFilteredQuestionsForProject,
  QuestionPolicyError,
  setProjectRating,
  submitQuestionResponses,
} from "@/lib/questions";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 4a Integration: Rating Gate, Filtering, Answers", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-06-20T10:00:00.000Z"));
  const prevKey = process.env.AI_API_KEY;

  beforeAll(async () => {
    delete process.env.AI_API_KEY;
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prevKey) process.env.AI_API_KEY = prevKey;
    await prisma.$disconnect();
  });

  it("blocks questions until rating gate is passed, appends RatingHistory, and filters by tech level", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4a-fl-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        status: "DRAFT",
        originalRequest: { create: { content: "Build a modern e-commerce website quickly." } },
      },
    });
    await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: true,
      clock,
    });

    // Gate blocks questions before rating
    const beforeGate = await getFilteredQuestionsForProject(prisma, project.id);
    expect(beforeGate?.ratingGatePassed).toBe(false);
    expect(beforeGate?.questions).toHaveLength(0);

    // Submit rating 2 -> zero basic or technical questions
    await setProjectRating(prisma, {
      projectId: project.id,
      ratingChoice: "numeric",
      clientTechLevel: 2,
      ratingSource: "client_link",
      clock,
    });

    const atRating2 = await getFilteredQuestionsForProject(prisma, project.id);
    expect(atRating2?.ratingGatePassed).toBe(true);
    expect(atRating2?.questions.every((q) => q.technicalLevel === "none")).toBe(true);

    // Forged attempt to answer a technical question at rating 2 is rejected
    const techQ = await prisma.clarificationQuestion.findFirstOrThrow({
      where: { projectId: project.id, technicalLevel: "technical" },
    });
    await expect(
      submitQuestionResponses(prisma, {
        projectId: project.id,
        answerSource: "client_link",
        items: [{ questionId: techQ.id, action: "text", text: "Next.js" }],
        clock,
      })
    ).rejects.toThrow(QuestionPolicyError);

    // Update rating to prefer_not_to_say -> append-only RatingHistory has 2 rows
    await setProjectRating(prisma, {
      projectId: project.id,
      ratingChoice: "prefer_not_to_say",
      clientTechLevel: null,
      ratingSource: "entered_by_freelancer_for_client",
      clock,
    });
    const historyCount = await prisma.ratingHistory.count({
      where: { projectId: project.id },
    });
    expect(historyCount).toBe(2);
  });

  it("handles skip, not_sure, you_decide, budget, and enforces MAX_QUESTIONS_PER_ROUND = 6", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4a-ans-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        status: "DRAFT",
        originalRequest: { create: { content: "Build a modern e-commerce website quickly." } },
      },
    });
    await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: true,
      clock,
    });

    await setProjectRating(prisma, {
      projectId: project.id,
      ratingChoice: "numeric",
      clientTechLevel: 9,
      ratingSource: "client_link",
      clock,
    });

    // Add 2 custom questions so total > 6 to test cap
    await prisma.clarificationQuestion.createMany({
      data: [
        {
          projectId: project.id,
          text: "Custom Q1",
          technicalLevel: "none",
          priority: 90,
          isCustomFreelancer: true,
        },
        {
          projectId: project.id,
          text: "Custom Q2",
          technicalLevel: "none",
          priority: 95,
          isCustomFreelancer: true,
        },
      ],
    });

    const round1 = await getFilteredQuestionsForProject(prisma, project.id, 6);
    expect(round1?.questions).toHaveLength(6);
    expect(round1?.overflowCount).toBe(2);

    const budgetQ = await prisma.clarificationQuestion.findFirstOrThrow({
      where: { projectId: project.id, questionType: "budget" },
    });
    const styleQ = await prisma.clarificationQuestion.findFirstOrThrow({
      where: { projectId: project.id, requirementStableKey: "design-style" },
    });
    const deadlineQ = await prisma.clarificationQuestion.findFirstOrThrow({
      where: { projectId: project.id, requirementStableKey: "deadline-target" },
    });
    const accountsQ = await prisma.clarificationQuestion.findFirstOrThrow({
      where: { projectId: project.id, requirementStableKey: "accounts-auth" },
    });

    await submitQuestionResponses(prisma, {
      projectId: project.id,
      answerSource: "client_link",
      items: [
        { questionId: budgetQ.id, action: "text", text: "2000 - 4000", budgetCurrency: "USD" },
        { questionId: styleQ.id, action: "skip" },
        { questionId: deadlineQ.id, action: "not_sure" },
        { questionId: accountsQ.id, action: "you_decide" },
      ],
      clock,
    });

    const updatedProject = await prisma.project.findUniqueOrThrow({
      where: { id: project.id },
    });
    expect(updatedProject.budgetStatus).toBe("stated");
    expect(Number(updatedProject.budgetMin)).toBe(2000);
    expect(Number(updatedProject.budgetMax)).toBe(4000);
    expect(updatedProject.budgetCurrency).toBe("USD");

    // Skip creates NO Answer record and sets isSkipped = true
    const skippedQ = await prisma.clarificationQuestion.findUniqueOrThrow({
      where: { id: styleQ.id },
      include: { answers: true },
    });
    expect(skippedQ.isSkipped).toBe(true);
    expect(skippedQ.answers).toHaveLength(0);

    // Only one isCurrent=true, withdrawnAt=null answer per question enforced by partial unique index
    const deadlineAnswers = await prisma.answer.findMany({
      where: { questionId: deadlineQ.id, isCurrent: true, withdrawnAt: null },
    });
    expect(deadlineAnswers).toHaveLength(1);
    expect(deadlineAnswers[0].answerType).toBe("not_sure");
  });
});
