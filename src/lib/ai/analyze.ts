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
            isCustomFreelancer: false,
            questionType: q.questionType,
          },
        });
      }

      const existingDeliverables = await tx.deliverable.count({
        where: { projectId: project.id, isDeleted: false },
      });
      if (existingDeliverables === 0) {
        for (let i = 0; i < out.deliverables.length; i++) {
          const d = out.deliverables[i];
          await tx.deliverable.create({
            data: {
              projectId: project.id,
              name: d.name,
              description: d.description,
              sortOrder: i,
            },
          });
        }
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
          summaryJson: out.metadata as unknown as Prisma.InputJsonValue,
          acceptedAt: params.autoActivateForClientIntake ? clock.now() : null,
        },
      });
    });

    return updatedAnalysis;
  } catch (err) {
    const failureCategory =
      err instanceof AIAnalysisError ? err.category : "provider_error";
    const retryCount = err instanceof AIAnalysisError ? err.retryCount : 0;

    await db.analysis.update({
      where: { id: analysis.id },
      data: {
        status: "FAILED",
        failureCategory,
        retryCount,
      },
    });
    throw err;
  }
}
