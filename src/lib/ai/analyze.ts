import type { AnalysisStatus, Prisma, PrismaClient } from "@prisma/client";
import { AIAnalysisError, runAIAnalysis, type AIKeyCandidate } from "./provider";
import { decryptSecret } from "../crypto";
import {
  isValidStatusProvenance,
  verifyQuoteInSources,
  type EvidenceSource,
} from "./evidence";
import { sanitizeTechnicalLevel, type RequirementItemInput } from "./schemas";
import { systemClock, type Clock } from "../clock";
import { notifyAdminsOfFailure } from "../notifications";

export async function executeInitialAnalysis(
  db: PrismaClient,
  params: {
    projectId: string;
    autoActivateForClientIntake?: boolean;
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const project = await db.project.findUnique({
    where: { id: params.projectId },
    include: { originalRequest: true },
  });

  if (!project || !project.originalRequest) {
    throw new Error("Project or original request not found.");
  }

  const lastAnalysis = await db.analysis.findFirst({
    where: { projectId: project.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const nextVersion = (lastAnalysis?.version ?? 0) + 1;

  const sources: EvidenceSource[] = [
    {
      sourceType: "original_request",
      sourceId: project.originalRequest.id,
      text: project.originalRequest.content,
    },
  ];

  const analysis = await db.analysis.create({
    data: {
      projectId: project.id,
      version: nextVersion,
      status: "RUNNING",
      lockVersion: project.lockVersion,
    },
  });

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

    const targetStatus: AnalysisStatus = params.autoActivateForClientIntake
      ? "ACTIVE"
      : "PENDING_REVIEW";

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

    const updatedAnalysis = await db.$transaction(async (tx) => {
      let demotedCount = 0;
      for (const item of allItems) {
        const match = verifyQuoteInSources(item.quote, sources);
        let finalStatus = item.status;

        if (
          !isValidStatusProvenance({
            status: finalStatus,
            provenance: item.provenance,
            hasVerifiedQuote: match.matched,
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
            explanation: item.explanation,
            status: finalStatus,
            provenance: item.provenance,
            isBlocking: item.isBlocking,
          },
        });

        if (match.matched && match.normalizedQuote !== undefined) {
          await tx.evidence.create({
            data: {
              requirementId: reqRow.id,
              sourceType: "original_request",
              originalRequestId: project.originalRequest!.id,
              quote: item.quote!,
              normalizedQuote: match.normalizedQuote,
              matchStart: match.matchStart!,
              matchEnd: match.matchEnd!,
            },
          });
        }
      }

      if (out.vagueTerms.length > 0) {
        await tx.vagueTerm.createMany({
          data: out.vagueTerms.map((vt) => {
            const match = verifyQuoteInSources(vt.quote, sources);
            return {
              analysisId: analysis.id,
              requirementStableKey: vt.requirementStableKey ?? null,
              term: vt.term,
              quote: vt.quote,
              matchStart: match.matchStart ?? 0,
              matchEnd: match.matchEnd ?? vt.quote.length,
              explanation: vt.explanation,
              resolved: false,
              resolvedManually: false,
            };
          }),
        });
      }

      if (out.clarificationQuestions.length > 0) {
        await tx.clarificationQuestion.createMany({
          data: out.clarificationQuestions.map((q) => ({
            projectId: project.id,
            analysisId: analysis.id,
            requirementStableKey: q.requirementStableKey ?? null,
            text: q.text,
            priority: q.priority,
            technicalLevel: sanitizeTechnicalLevel(q.technicalLevel),
            essential: q.essential,
            isCustomFreelancer: false,
            questionType: q.questionType,
          })),
        });
      }

      const existingDeliverables = await tx.deliverable.count({
        where: { projectId: project.id, isDeleted: false },
      });
      if (existingDeliverables === 0 && out.deliverables.length > 0) {
        await tx.deliverable.createMany({
          data: out.deliverables.map((d, i) => ({
            projectId: project.id,
            name: d.name,
            description: d.description,
            sortOrder: i,
          })),
        });
      }

      await tx.project.update({
        where: { id: project.id },
        data: {
          title: project.title || out.metadata.suggestedTitle || null,
          category: project.category || out.metadata.suggestedCategory || null,
          publicSummaryDraft:
            project.publicSummaryDraft || out.metadata.refinedSummary,
          status: params.autoActivateForClientIntake
            ? "AWAITING_CLIENT_CLARIFICATION"
            : project.status,
        },
      });

      return tx.analysis.update({
        where: { id: analysis.id },
        data: {
          status: targetStatus,
          isDemo: aiResult.isDemo,
          provider: aiResult.provider,
          model: aiResult.model,
          retryCount: aiResult.retryCount,
          summaryJson: {
            ...(out.metadata as Record<string, unknown>),
            reviewFlags: {
              requiresReview: aiResult.downgradedCount > 0 || demotedCount > 0,
              downgradedByAI: aiResult.downgradedCount,
              invalidStatusProvenance: demotedCount,
              contradictions: 0,
            },
          } as unknown as Prisma.InputJsonValue,
          acceptedAt: params.autoActivateForClientIntake ? clock.now() : null,
        },
      });
    });

    return updatedAnalysis;
  } catch (err) {
    const failureCategory =
      err instanceof AIAnalysisError ? err.category : "provider_error";
    const retryCount = err instanceof AIAnalysisError ? err.retryCount : 0;
    const errMessage = err instanceof Error ? err.message : "Unknown AI analysis failure.";

    await db.analysis.update({
      where: { id: analysis.id },
      data: {
        status: "FAILED",
        failureCategory,
        retryCount,
      },
    });
    await notifyAdminsOfFailure(db, {
      projectId: project.id,
      type: "AI_ANALYSIS_FAILED",
      message: `[AI Analysis Failed] Project "${project.title || project.id}" (Analysis v${nextVersion}, category: ${failureCategory}, retries: ${retryCount}): ${errMessage}`,
    });
    throw err;
  }
}
