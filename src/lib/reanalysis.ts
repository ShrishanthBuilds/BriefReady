import type { Prisma, PrismaClient } from "@prisma/client";
import { AIAnalysisError, runAIAnalysis, type AIKeyCandidate } from "./ai/provider";
import { decryptSecret } from "./crypto";
import {
  isValidStatusProvenance,
  verifyQuoteInSources,
  type EvidenceSource,
} from "./ai/evidence";
import { sanitizeTechnicalLevel, type RequirementItemInput } from "./ai/schemas";
import { systemClock, type Clock } from "./clock";
import { config } from "./config";
import {
  acquireAnalysisLock,
  cancelAnalysisLock,
  commitAnalysisWithLock,
} from "./locks";
import { notifyAdminsOfFailure } from "./notifications";
import { generateBriefSections } from "./brief";

export interface ContradictionItem {
  stableKey: string;
  statementA: string;
  sourceA: string;
  statementB: string;
  sourceB: string;
  followUpQuestion: string;
}

export function detectContradictions(
  originalRequest: string,
  answers: Array<{ id: string; questionText: string; text: string }>
): ContradictionItem[] {
  const contradictions: ContradictionItem[] = [];
  const sources = [
    { label: "Original request", text: originalRequest },
    ...answers.map((a) => ({
      label: `Answer to "${a.questionText}"`,
      text: a.text,
    })),
  ];

  const rules: Array<{
    stableKey: string;
    patternA: RegExp;
    patternB: RegExp;
  }> = [
    {
      stableKey: "accounts-auth",
      patternA: /\b(no\s+user\s+accounts?|no\s+login|guest\s+only|without\s+accounts?)\b/i,
      patternB: /\b(require\s+login|user\s+accounts?\s+required|must\s+register|create\s+accounts?)\b/i,
    },
    {
      stableKey: "payments-method",
      patternA: /\b(no\s+online\s+payments?|cash\s+only|offline\s+payment)\b/i,
      patternB: /\b(stripe|paypal|credit\s+card\s+payments?|online\s+payments?\s+required)\b/i,
    },
    {
      stableKey: "platform-type",
      patternA: /\b(website\s+only|web\s+only|no\s+mobile\s+app)\b/i,
      patternB: /\b(ios\s+and\s+android|native\s+mobile\s+app|mobile\s+app\s+only)\b/i,
    },
    {
      stableKey: "timeline-deadline",
      patternA: /\b(no\s+fixed\s+deadline|flexible\s+timeline|no\s+rush|whenever\s+ready)\b/i,
      patternB: /\b(within\s+\d+\s+(?:days?|weeks?)|fixed\s+deadline|hard\s+deadline|must\s+launch\s+by)\b/i,
    },
    {
      stableKey: "budget-conflict",
      patternA: /\b(no\s+budget\s+set|not\s+sure\s+about\s+budget|no\s+defined\s+budget)\b/i,
      patternB: /(?:\$|USD|EUR|GBP|INR)\s*\d[\d,]*/i,
    },
    {
      stableKey: "cms-admin",
      patternA: /\b(static\s+site|no\s+admin\s+panel|no\s+cms|hardcoded\s+content)\b/i,
      patternB: /\b(admin\s+(?:panel|dashboard)|cms|content\s+management|edit\s+(?:pages|content)\s+ourselves)\b/i,
    },
    {
      stableKey: "localization",
      patternA: /\b(english\s+only|single\s+language)\b/i,
      patternB: /\b(multi[-\s]?language|multilingual|bilingual|spanish|french|german|arabic)\b/i,
    },
    {
      stableKey: "design-assets",
      patternA: /\b(figma\s+(?:file|designs?)\s+ready|already\s+have\s+(?:designs?|branding))\b/i,
      patternB: /\b(need\s+full\s+(?:branding|design)|no\s+designs?\s+yet|design\s+from\s+scratch)\b/i,
    },
  ];

  for (const rule of rules) {
    const matchA = sources.find((s) => rule.patternA.test(s.text));
    const matchB = sources.find((s) => rule.patternB.test(s.text));
    if (matchA && matchB && matchA.text !== matchB.text) {
      contradictions.push({
        stableKey: rule.stableKey,
        statementA: matchA.text.trim(),
        sourceA: matchA.label,
        statementB: matchB.text.trim(),
        sourceB: matchB.label,
        followUpQuestion: `We noticed two different notes: (${matchA.label}) "${matchA.text.trim()}" and (${matchB.label}) "${matchB.text.trim()}". Which option would you like us to follow?`,
      });
    }
  }

  return contradictions;
}

export async function runLockedReanalysis(
  db: PrismaClient,
  params: {
    projectId: string;
    lockOwnerId: string;
    clock?: Clock;
    timeoutMs?: number;
  }
) {
  const clock = params.clock ?? systemClock;
  const timeoutMs = params.timeoutMs ?? config.analysisLockTimeoutMs;

  const lock = await acquireAnalysisLock(
    db,
    params.projectId,
    params.lockOwnerId,
    clock,
    timeoutMs
  );

  // Capture fixed snapshot of original request + current non-withdrawn answers
  const [project, currentAnswers] = await Promise.all([
    db.project.findUniqueOrThrow({
      where: { id: params.projectId },
      include: { originalRequest: true },
    }),
    db.answer.findMany({
      where: {
        projectId: params.projectId,
        isCurrent: true,
        withdrawnAt: null,
      },
      include: { question: { select: { text: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  if (!project.originalRequest) {
    throw new Error("Original request not found.");
  }

  const lastAnalysis = await db.analysis.findFirst({
    where: { projectId: project.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const nextVersion = (lastAnalysis?.version ?? 0) + 1;

  const analysis = await db.analysis.create({
    data: {
      projectId: project.id,
      version: nextVersion,
      status: "RUNNING",
      lockVersion: lock.lockVersion,
    },
  });

  if (currentAnswers.length > 0) {
    await db.analysisAnswer.createMany({
      data: currentAnswers.map((a) => ({
        analysisId: analysis.id,
        answerId: a.id,
      })),
    });
  }

  const answerInputs = currentAnswers
    .filter((a) => a.answerType === "text" && a.text)
    .map((a) => ({
      id: a.id,
      questionText: a.question.text,
      text: a.text!,
    }));

  const sources: EvidenceSource[] = [
    {
      sourceType: "original_request",
      sourceId: project.originalRequest.id,
      text: project.originalRequest.content,
    },
    ...answerInputs.map((a) => ({
      sourceType: "client_answer" as const,
      sourceId: a.id,
      text: a.text,
    })),
  ];

  try {
    const dbKeyRows = await db.aiProviderKey.findMany({
      where: { isActive: true },
      orderBy: [{ lastTestOk: "desc" }, { createdAt: "asc" }],
    });
    const dbCandidates: AIKeyCandidate[] = [];
    for (const row of dbKeyRows) {
      try {
        dbCandidates.push({
          id: row.id,
          provider: row.provider,
          baseUrl: row.baseUrl,
          model: row.model,
          apiKey: decryptSecret(row.encryptedKey),
        });
      } catch {
        // skip unreadable key
      }
    }

    const aiResult = await runAIAnalysis({
      originalRequest: project.originalRequest.content,
      answers: answerInputs,
      dbCandidates,
      onKeyFailure: async (info) => {
        if (info.keyId && info.category === "provider_error") {
          await db.aiProviderKey
            .update({
              where: { id: info.keyId },
              data: {
                lastTestOk: false,
                lastTestStatus: info.message.slice(0, 200),
                lastTestedAt: clock.now(),
              },
            })
            .catch(() => {});
        }
        await notifyAdminsOfFailure(db, {
          projectId: project.id,
          type: "AI_KEY_FAILOVER",
          message: `[AI Key Failover] Project "${project.title || project.id}" — ${info.provider}/${info.model} (${info.category}): ${info.message}`,
        });
      },
    });

    const contradictions = detectContradictions(
      project.originalRequest.content,
      answerInputs
    );

    const out = aiResult.output;
    const allItems: RequirementItemInput[] = [
      ...out.confirmedRequirements,
      ...out.unclearRequirements,
      ...out.missingRequirements,
      ...out.features,
      ...out.constraints,
      ...out.deadlines,
      ...out.clientResponsibilities,
      ...out.freelancerResponsibilities,
    ];

    const youDecideKeys = new Set(
      currentAnswers
        .filter((a) => a.answerType === "you_decide")
        .map((a) => a.questionId)
    );
    const youDecideQuestions = youDecideKeys.size
      ? await db.clarificationQuestion.findMany({
          where: { id: { in: Array.from(youDecideKeys) } },
          select: { requirementStableKey: true },
        })
      : [];
    const delegatedStableKeys = new Set(
      youDecideQuestions
        .map((q) => q.requirementStableKey)
        .filter((k): k is string => Boolean(k))
    );

    const contradictionByKey = new Map(
      contradictions.map((c) => [c.stableKey, c])
    );

    await commitAnalysisWithLock(
      db,
      {
        projectId: project.id,
        analysisId: analysis.id,
        expectedLockVersion: lock.lockVersion,
        expectedLockOwnerId: params.lockOwnerId,
        targetStatus: "PENDING_REVIEW",
        nextLinkState: "HELD_FOR_REVIEW",
      },
      clock,
      async (tx) => {
        const detectedKeys = new Set<string>();
        let demotedCount = 0;

        for (const item of allItems) {
          detectedKeys.add(item.stableKey);
          const contradiction = contradictionByKey.get(item.stableKey);
          const match = verifyQuoteInSources(item.quote, sources);
          let finalStatus = item.status;
          let explanation = item.explanation;

          if (contradiction) {
            finalStatus = "UNCLEAR";
            explanation = `Contradiction flagged: (${contradiction.sourceA}) "${contradiction.statementA}" vs (${contradiction.sourceB}) "${contradiction.statementB}".`;
          } else if (
            delegatedStableKeys.has(item.stableKey) &&
            item.status !== "CONFIRMED"
          ) {
            finalStatus = "FREELANCER_DECISION";
          } else if (
            !isValidStatusProvenance({
              status: finalStatus,
              provenance: item.provenance,
              hasVerifiedQuote: match.matched,
              isYouDecideAnswer: delegatedStableKeys.has(item.stableKey),
            })
          ) {
            finalStatus = "UNCLEAR";
            demotedCount += 1;
          }

          const reqRow = await tx.requirement.create({
            data: {
              projectId: project.id,
              analysisId: analysis.id,
              stableKey: item.stableKey,
              description: item.description,
              category: item.category,
              explanation,
              status: finalStatus,
              provenance: item.provenance,
              isBlocking: item.isBlocking,
            },
          });

          if (match.matched && match.normalizedQuote !== undefined) {
            await tx.evidence.create({
              data: {
                requirementId: reqRow.id,
                sourceType: match.sourceType!,
                originalRequestId:
                  match.sourceType === "original_request"
                    ? match.sourceId!
                    : null,
                answerId:
                  match.sourceType === "client_answer" ? match.sourceId! : null,
                quote: item.quote!,
                normalizedQuote: match.normalizedQuote,
                matchStart: match.matchStart!,
                matchEnd: match.matchEnd!,
              },
            });
          }
        }

        // Keep previously active requirements that were not re-detected as "no longer detected"
        await tx.requirement.updateMany({
          where: {
            projectId: project.id,
            analysis: { status: "ACTIVE" },
            stableKey: { notIn: Array.from(detectedKeys) },
            isDeleted: false,
          },
          data: { noLongerDetected: true },
        });

        for (const vt of out.vagueTerms) {
          const match = verifyQuoteInSources(vt.quote, sources);
          await tx.vagueTerm.create({
            data: {
              analysisId: analysis.id,
              requirementStableKey: vt.requirementStableKey ?? null,
              term: vt.term,
              quote: vt.quote,
              matchStart: match.matchStart ?? 0,
              matchEnd: match.matchEnd ?? vt.quote.length,
              explanation: vt.explanation,
              resolved: false,
              resolvedManually: false,
            },
          });
        }

        for (const c of contradictions) {
          if (!detectedKeys.has(c.stableKey)) {
            await tx.requirement.create({
              data: {
                projectId: project.id,
                analysisId: analysis.id,
                stableKey: c.stableKey,
                description: `Resolve contradiction for ${c.stableKey}`,
                category: "contradiction",
                explanation: `(${c.sourceA}) "${c.statementA}" vs (${c.sourceB}) "${c.statementB}"`,
                status: "UNCLEAR",
                provenance: "client_answer",
                isBlocking: true,
              },
            });
          }
          await tx.clarificationQuestion.create({
            data: {
              projectId: project.id,
              analysisId: analysis.id,
              requirementStableKey: c.stableKey,
              text: c.followUpQuestion,
              priority: 5,
              technicalLevel: "none",
              essential: true,
              questionType: "contradiction",
            },
          });
        }

        for (const q of out.clarificationQuestions) {
          await tx.clarificationQuestion.create({
            data: {
              projectId: project.id,
              analysisId: analysis.id,
              requirementStableKey: q.requirementStableKey ?? null,
              text: q.text,
              priority: q.priority,
              technicalLevel: sanitizeTechnicalLevel(q.technicalLevel),
              essential: q.essential,
              questionType: q.questionType,
            },
          });
        }

        await tx.analysis.update({
          where: { id: analysis.id },
          data: {
            isDemo: aiResult.isDemo,
            provider: aiResult.provider,
            model: aiResult.model,
            retryCount: aiResult.retryCount,
            summaryJson: {
              ...(out.metadata as Record<string, unknown>),
              contradictions,
              reviewFlags: {
                requiresReview:
                  aiResult.downgradedCount > 0 ||
                  demotedCount > 0 ||
                  contradictions.length > 0,
                downgradedByAI: aiResult.downgradedCount,
                invalidStatusProvenance: demotedCount,
                contradictions: contradictions.length,
              },
            } as unknown as Prisma.InputJsonValue,
          },
        });
      }
    );

    return db.analysis.findUniqueOrThrow({ where: { id: analysis.id } });
  } catch (err) {
    const failureCategory =
      err instanceof AIAnalysisError ? err.category : "provider_error";
    const retryCount = err instanceof AIAnalysisError ? err.retryCount : 0;
    const errMessage = err instanceof Error ? err.message : "Unknown re-analysis failure.";

    await db.analysis.update({
      where: { id: analysis.id },
      data: { status: "FAILED", failureCategory, retryCount },
    });
    await cancelAnalysisLock(db, project.id, clock);
    await notifyAdminsOfFailure(db, {
      projectId: project.id,
      type: "AI_REANALYSIS_FAILED",
      message: `[AI Re-analysis Failed] Project "${project.title || project.id}" (Analysis v${nextVersion}, category: ${failureCategory}, retries: ${retryCount}): ${errMessage}`,
    });
    throw err;
  }
}

export async function cancelHoldOrRunningAnalysis(
  db: PrismaClient,
  projectId: string,
  clock: Clock = systemClock
) {
  const now = clock.now();
  await cancelAnalysisLock(db, projectId, clock);

  await db.$transaction(async (tx) => {
    await tx.analysis.updateMany({
      where: {
        projectId,
        status: { in: ["RUNNING", "PENDING_REVIEW"] },
      },
      data: { status: "REJECTED", rejectedAt: now },
    });

    await tx.clientLink.updateMany({
      where: {
        projectId,
        state: { in: ["LOCKED_ANALYSIS", "HELD_FOR_REVIEW"] },
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { state: "OPEN", heldAt: null },
    });
  });
}

export async function reviewPendingAnalysis(
  db: PrismaClient,
  params: {
    projectId: string;
    analysisId: string;
    action: "accept" | "reject";
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const target = await db.analysis.findFirst({
    where: { id: params.analysisId, projectId: params.projectId },
  });
  if (!target) throw new Error("Analysis not found.");
  if (target.status !== "PENDING_REVIEW") {
    throw new Error(`Cannot ${params.action} analysis in status ${target.status}.`);
  }

  if (params.action === "reject") {
    return db.$transaction(async (tx) => {
      const rej = await tx.analysis.update({
        where: { id: target.id },
        data: { status: "REJECTED", rejectedAt: now },
      });
      await tx.clientLink.updateMany({
        where: {
          projectId: params.projectId,
          state: "HELD_FOR_REVIEW",
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { state: "OPEN", heldAt: null },
      });
      return rej;
    });
  }

  const accepted = await db.$transaction(async (tx) => {
    await tx.analysis.updateMany({
      where: { projectId: params.projectId, status: "ACTIVE" },
      data: { status: "SUPERSEDED" },
    });

    const accepted = await tx.analysis.update({
      where: { id: target.id },
      data: { status: "ACTIVE", acceptedAt: now },
    });

    // Resolve vague terms whose related requirement now has concrete Confirmed evidence
    const confirmedReqs = await tx.requirement.findMany({
      where: {
        analysisId: target.id,
        status: "CONFIRMED",
        evidences: { some: { withdrawal: null } },
      },
      select: { stableKey: true },
    });
    const confirmedKeys = confirmedReqs.map((r) => r.stableKey);

    if (confirmedKeys.length > 0) {
      await tx.vagueTerm.updateMany({
        where: {
          analysisId: target.id,
          requirementStableKey: { in: confirmedKeys },
        },
        data: { resolved: true },
      });
      await tx.itemDecision.updateMany({
        where: {
          projectId: params.projectId,
          requirementStableKey: { in: confirmedKeys },
          status: "active",
        },
        data: { status: "superseded", supersededAt: now },
      });
    }

    await tx.clientLink.updateMany({
      where: {
        projectId: params.projectId,
        state: "HELD_FOR_REVIEW",
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { state: "OPEN", heldAt: null },
    });

    const openEssentialCount = await tx.clarificationQuestion.count({
      where: {
        projectId: params.projectId,
        essential: true,
        answers: { none: { isCurrent: true, withdrawnAt: null } },
      },
    });

    await tx.project.update({
      where: { id: params.projectId },
      data: {
        status:
          openEssentialCount > 0 ? "AWAITING_CLIENT_CLARIFICATION" : "DRAFT",
      },
    });

    return accepted;
  });

  // Keep a clean, never-manually-edited draft in sync with the accepted analysis
  await refreshCleanBriefDraft(db, params.projectId);

  return accepted;
}

/**
 * Refresh a project's draft brief from the latest requirements when the draft
 * has no manual edits (isDirty) and no formal version has been cut yet.
 * This removes the need to click "Regenerate" after every analysis.
 */
async function refreshCleanBriefDraft(
  db: PrismaClient,
  projectId: string
): Promise<void> {
  try {
    const brief = await db.brief.findUnique({
      where: { projectId },
      include: { versions: { select: { id: true }, take: 1 } },
    });
    if (!brief || brief.isDirty || brief.versions.length > 0) return;

    const sections = await generateBriefSections(db, projectId);
    await db.brief.update({
      where: { id: brief.id },
      data: {
        draftSectionsJson: sections as unknown as Prisma.InputJsonValue,
        isDirty: false,
      },
    });
  } catch {
    // Draft refresh is best-effort and must never block analysis acceptance.
  }
}

/**
 * Accept a freshly created analysis automatically when the reviewer flags say
 * nothing needs human attention (no contradictions, no downgraded evidence).
 * Returns true when the analysis was auto-accepted.
 */
export async function autoAcceptAnalysisIfSafe(
  db: PrismaClient,
  params: {
    projectId: string;
    analysisId: string;
    clock?: Clock;
  }
): Promise<boolean> {
  const analysis = await db.analysis.findFirst({
    where: { id: params.analysisId, projectId: params.projectId },
    select: { status: true, summaryJson: true },
  });
  if (!analysis || analysis.status !== "PENDING_REVIEW") return false;

  const flags = (
    analysis.summaryJson as Record<string, unknown> | null
  )?.reviewFlags as { requiresReview?: boolean } | undefined;
  if (flags?.requiresReview) return false;

  await reviewPendingAnalysis(db, {
    projectId: params.projectId,
    analysisId: params.analysisId,
    action: "accept",
    clock: params.clock,
  });
  return true;
}

export async function withdrawClientAnswer(
  db: PrismaClient,
  params: {
    projectId: string;
    answerId: string;
    reason?: string;
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  return db.$transaction(async (tx) => {
    const answer = await tx.answer.findFirst({
      where: { id: params.answerId, projectId: params.projectId },
    });
    if (!answer) throw new Error("Answer not found.");
    if (answer.withdrawnAt) return { alreadyWithdrawn: true };

    await tx.answer.update({
      where: { id: answer.id },
      data: { withdrawnAt: now, isCurrent: false },
    });

    // Mark affected analyses stale
    const affectedLinks = await tx.analysisAnswer.findMany({
      where: { answerId: answer.id },
      select: { analysisId: true },
    });
    const affectedAnalysisIds = affectedLinks.map((a) => a.analysisId);

    if (affectedAnalysisIds.length > 0) {
      await tx.analysis.updateMany({
        where: {
          id: { in: affectedAnalysisIds },
          status: { in: ["ACTIVE", "PENDING_REVIEW"] },
        },
        data: { status: "STALE" },
      });
    }

    // Create immutable EvidenceWithdrawal records & mark supported requirements Unclear
    const evidences = await tx.evidence.findMany({
      where: { answerId: answer.id },
      include: { requirement: true },
    });

    const affectedReqIds: string[] = [];
    const affectedStableKeys: string[] = [];

    for (const ev of evidences) {
      await tx.evidenceWithdrawal.upsert({
        where: { evidenceId: ev.id },
        update: {},
        create: {
          evidenceId: ev.id,
          answerId: answer.id,
          reason: params.reason ?? "Withdrawn by client",
          createdAt: now,
        },
      });
      affectedReqIds.push(ev.requirementId);
      affectedStableKeys.push(ev.requirement.stableKey);
    }

    if (affectedReqIds.length > 0) {
      await tx.requirement.updateMany({
        where: { id: { in: affectedReqIds } },
        data: { status: "UNCLEAR" },
      });
    }

    if (affectedStableKeys.length > 0) {
      await tx.vagueTerm.updateMany({
        where: {
          analysis: { projectId: params.projectId },
          requirementStableKey: { in: affectedStableKeys },
          resolvedManually: false,
        },
        data: { resolved: false },
      });
    }

    const project = await tx.project.findUniqueOrThrow({
      where: { id: params.projectId },
      select: { id: true, ownerId: true, title: true, status: true },
    });

    if (project.status === "BRIEF_READY") {
      await tx.briefConfirmation.updateMany({
        where: { projectId: project.id, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { status: "DRAFT" },
      });
    }

    await tx.notification.create({
      data: {
        recipientUserId: project.ownerId,
        projectId: project.id,
        type: "ANSWER_WITHDRAWN",
        message: `An answer was withdrawn on "${project.title || "Untitled project"}". Re-analysis is required.`,
      },
    });

    return { alreadyWithdrawn: false };
  });
}
