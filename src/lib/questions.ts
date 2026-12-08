import type {
  AnswerSource,
  AnswerType,
  PrismaClient,
  RatingChoice,
  RatingSource,
  TechnicalLevel,
} from "@prisma/client";
import { z } from "zod";
import { config } from "./config";
import { systemClock, type Clock } from "./clock";

export const ratingInputSchema = z
  .object({
    ratingChoice: z.enum(["numeric", "prefer_not_to_say"]),
    clientTechLevel: z.unknown().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.ratingChoice === "prefer_not_to_say") {
      if (val.clientTechLevel !== undefined && val.clientTechLevel !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "clientTechLevel must be null when prefer_not_to_say is selected.",
          path: ["clientTechLevel"],
        });
      }
      return;
    }

    if (
      typeof val.clientTechLevel !== "number" ||
      !Number.isInteger(val.clientTechLevel) ||
      val.clientTechLevel < 0 ||
      val.clientTechLevel > 10
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "clientTechLevel must be an integer between 0 and 10.",
        path: ["clientTechLevel"],
      });
    }
  });

export function isTechnicalLevelAllowed(
  questionLevel: TechnicalLevel,
  ratingChoice: RatingChoice | null,
  clientTechLevel: number | null
): boolean {
  if (!ratingChoice) return false;
  if (questionLevel === "none") return true;
  if (ratingChoice === "prefer_not_to_say" || clientTechLevel === null) {
    return false;
  }
  if (clientTechLevel <= 3) return false;
  if (questionLevel === "basic") return clientTechLevel >= 4;
  if (questionLevel === "technical") return clientTechLevel >= 8;
  return false;
}

export async function setProjectRating(
  db: PrismaClient,
  params: {
    projectId: string;
    ratingChoice: RatingChoice;
    clientTechLevel: number | null;
    ratingSource: RatingSource;
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();
  const normalizedLevel =
    params.ratingChoice === "numeric" ? params.clientTechLevel : null;

  return db.$transaction(async (tx) => {
    await tx.ratingHistory.create({
      data: {
        projectId: params.projectId,
        ratingChoice: params.ratingChoice,
        clientTechLevel: normalizedLevel,
        ratingSource: params.ratingSource,
        createdAt: now,
      },
    });

    return tx.project.update({
      where: { id: params.projectId },
      data: {
        ratingChoice: params.ratingChoice,
        clientTechLevel: normalizedLevel,
        ratingSource: params.ratingSource,
        ratingUpdatedAt: now,
      },
    });
  });
}

export async function getFilteredQuestionsForProject(
  db: PrismaClient,
  projectId: string,
  maxPerRound: number = config.maxQuestionsPerRound
) {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      ratingChoice: true,
      clientTechLevel: true,
      ratingSource: true,
      ratingUpdatedAt: true,
    },
  });

  if (!project) return null;

  // Rating gate: no questions returned until ratingChoice is answered
  if (!project.ratingChoice) {
    return {
      ratingGatePassed: false as const,
      rating: project,
      questions: [],
      overflowCount: 0,
    };
  }

  // Only include questions from ACTIVE analyses or custom freelancer questions
  const allQuestions = await db.clarificationQuestion.findMany({
    where: {
      projectId,
      OR: [
        { isCustomFreelancer: true },
        { analysis: { status: "ACTIVE" } },
      ],
    },
    orderBy: [
      { essential: "desc" },
      { priority: "asc" },
      { createdAt: "asc" },
    ],
    include: {
      answers: {
        where: { isCurrent: true, withdrawnAt: null },
        take: 1,
      },
    },
  });

  // Never repeat answered questions in the active round; filter by ratingChoice/clientTechLevel first, then cap
  const eligibleUnanswered = allQuestions.filter((q) => {
    const isAnswered = q.answers.length > 0;
    if (isAnswered) return false;
    return isTechnicalLevelAllowed(
      q.technicalLevel,
      project.ratingChoice,
      project.clientTechLevel
    );
  });

  const roundQuestions = eligibleUnanswered.slice(0, maxPerRound);
  const overflowCount = Math.max(0, eligibleUnanswered.length - maxPerRound);

  return {
    ratingGatePassed: true as const,
    rating: project,
    questions: roundQuestions,
    overflowCount,
  };
}

export function parseBudgetText(text: string): {
  budgetStatus: "stated" | "vague" | "not_specified";
  budgetMin: number | null;
  budgetMax: number | null;
} {
  const trimmed = text.trim();
  if (!trimmed) {
    return { budgetStatus: "not_specified", budgetMin: null, budgetMax: null };
  }

  if (/\b(affordable|cheap|reasonable|flexible|tbd|not sure)\b/i.test(trimmed)) {
    return { budgetStatus: "vague", budgetMin: null, budgetMax: null };
  }

  const numbers = trimmed
    .replace(/,/g, "")
    .match(/\d+(?:\.\d{1,2})?/g)
    ?.map((n) => Number.parseFloat(n))
    .filter((n) => Number.isFinite(n) && n >= 0);

  if (!numbers || numbers.length === 0) {
    return { budgetStatus: "vague", budgetMin: null, budgetMax: null };
  }

  if (numbers.length === 1) {
    return {
      budgetStatus: "stated",
      budgetMin: numbers[0],
      budgetMax: numbers[0],
    };
  }

  const min = Math.min(numbers[0], numbers[1]);
  const max = Math.max(numbers[0], numbers[1]);
  return { budgetStatus: "stated", budgetMin: min, budgetMax: max };
}

export interface SubmitAnswerItem {
  questionId: string;
  action: "text" | "not_sure" | "you_decide" | "skip";
  text?: string | null;
  budgetCurrency?: string | null;
}

export class QuestionPolicyError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "QuestionPolicyError";
  }
}

export async function submitQuestionResponses(
  db: PrismaClient,
  params: {
    projectId: string;
    answerSource: AnswerSource;
    items: SubmitAnswerItem[];
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  if (params.items.length === 0) {
    throw new QuestionPolicyError(400, "Empty submission is not allowed.");
  }

  const project = await db.project.findUnique({
    where: { id: params.projectId },
    select: {
      id: true,
      status: true,
      ratingChoice: true,
      clientTechLevel: true,
    },
  });

  if (!project) {
    throw new QuestionPolicyError(404, "Project not found.");
  }

  if (!project.ratingChoice) {
    throw new QuestionPolicyError(
      403,
      "Technical comfort rating must be submitted before answering questions."
    );
  }

  const questionIds = params.items.map((i) => i.questionId);
  const questions = await db.clarificationQuestion.findMany({
    where: {
      id: { in: questionIds },
      projectId: project.id,
      OR: [
        { isCustomFreelancer: true },
        { analysis: { status: "ACTIVE" } },
      ],
    },
  });
  const qMap = new Map(questions.map((q) => [q.id, q]));

  // Validate every item before writing
  for (const item of params.items) {
    const q = qMap.get(item.questionId);
    if (!q) {
      throw new QuestionPolicyError(404, `Question ${item.questionId} not found.`);
    }
    if (
      !isTechnicalLevelAllowed(
        q.technicalLevel,
        project.ratingChoice,
        project.clientTechLevel
      )
    ) {
      throw new QuestionPolicyError(
        403,
        "Question is not permitted for the current technical comfort rating."
      );
    }
    if (item.action === "text") {
      const txt = item.text?.trim() ?? "";
      if (!txt) {
        throw new QuestionPolicyError(400, "Answer text cannot be empty.");
      }
      if (txt.length > config.maxAnswerLength) {
        throw new QuestionPolicyError(
          400,
          `Answer exceeds ${config.maxAnswerLength} characters.`
        );
      }
    }
  }

  return db.$transaction(async (tx) => {
    const createdAnswers = [];

    for (const item of params.items) {
      const q = qMap.get(item.questionId)!;

      if (item.action === "skip") {
        // Spec: Skip sets isSkipped=true without creating an Answer record or altering any prior current answer
        await tx.clarificationQuestion.update({
          where: { id: q.id },
          data: { isSkipped: true },
        });
        continue;
      }

      const answerType: AnswerType = item.action;
      const cleanText = item.action === "text" ? item.text!.trim() : null;

      let budgetMin: number | null = null;
      let budgetMax: number | null = null;
      let budgetCurrency: string | null = null;
      let parsedBudgetStatus: "stated" | "vague" | "not_specified" | null = null;

      if (q.questionType === "budget" && item.action === "text" && cleanText) {
        const parsed = parseBudgetText(cleanText);
        budgetMin = parsed.budgetMin;
        budgetMax = parsed.budgetMax;
        budgetCurrency = item.budgetCurrency?.trim() || "USD";
        parsedBudgetStatus = parsed.budgetStatus;
      }

      // Demote any existing current answer for this question
      await tx.answer.updateMany({
        where: { questionId: q.id, isCurrent: true },
        data: { isCurrent: false },
      });

      const lastVer = await tx.answer.findFirst({
        where: { questionId: q.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });

      const answer = await tx.answer.create({
        data: {
          questionId: q.id,
          projectId: project.id,
          version: (lastVer?.version ?? 0) + 1,
          answerType,
          answerSource: params.answerSource,
          text: cleanText,
          budgetMin,
          budgetMax,
          budgetCurrency,
          isCurrent: true,
          createdAt: now,
        },
      });
      createdAnswers.push(answer);

      if (q.questionType === "budget" && parsedBudgetStatus) {
        await tx.project.update({
          where: { id: project.id },
          data: {
            budgetMin,
            budgetMax,
            budgetCurrency,
            budgetStatus: parsedBudgetStatus,
            budgetSourceAnswerId: answer.id,
          },
        });
      }

      // Spec: "You decide" permits the related requirement to become Freelancer decision with client provenance
      if (answerType === "you_decide" && q.requirementStableKey) {
        await tx.requirement.updateMany({
          where: {
            projectId: project.id,
            stableKey: q.requirementStableKey,
            isDeleted: false,
          },
          data: {
            status: "FREELANCER_DECISION",
            provenance:
              params.answerSource === "client_link"
                ? "client_answer"
                : "freelancer_edited",
          },
        });
      }
    }

    // Manual fallback on Brief Ready returns project to Draft & supersedes active BriefConfirmation
    if (
      project.status === "BRIEF_READY" &&
      params.answerSource === "entered_by_freelancer" &&
      createdAnswers.length > 0
    ) {
      await tx.briefConfirmation.updateMany({
        where: { projectId: project.id, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { status: "DRAFT" },
      });
    } else if (
      params.answerSource === "client_link" &&
      createdAnswers.length > 0
    ) {
      await tx.project.update({
        where: { id: project.id },
        data: { status: "ANSWERS_RECEIVED" },
      });
    }

    return createdAnswers;
  });
}
