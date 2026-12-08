import type {
  DecisionType,
  Prisma,
  PrismaClient,
  ResolutionStatus,
} from "@prisma/client";
import { generatedBriefSchema } from "./ai/schemas";
import { BRIEF_SECTION_LABELS, type BriefSections } from "./brief-types";
import { systemClock, type Clock } from "./clock";
import { hashToken } from "./crypto";

export { BRIEF_SECTION_LABELS, type BriefSections };

export class BriefConflictError extends Error {
  constructor(
    public readonly latestVersionNumber: number,
    public readonly latestSections: BriefSections
  ) {
    super("Brief was modified elsewhere. Please reload, compare, or save a copy.");
    this.name = "BriefConflictError";
  }
}

export class BriefConfirmationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "BriefConfirmationError";
  }
}

export function computeSnapshotHash(snapshot: unknown): string {
  return hashToken(JSON.stringify(snapshot));
}

export async function generateBriefSections(
  db: PrismaClient,
  projectId: string
): Promise<BriefSections> {
  const project = await db.project.findUniqueOrThrow({
    where: { id: projectId },
    include: {
      requirements: {
        where: {
          isDeleted: false,
          noLongerDetected: false,
          OR: [
            { analysisId: null },
            { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
          ],
        },
        orderBy: { createdAt: "asc" },
      },
      deliverables: {
        where: { isDeleted: false },
        orderBy: { sortOrder: "asc" },
      },
      itemDecisions: {
        where: { status: "active" },
      },
    },
  });

  const confirmed = project.requirements.filter((r) => r.status === "CONFIRMED");
  const unresolved = project.requirements.filter(
    (r) => r.status === "UNCLEAR" || r.status === "MISSING"
  );
  const freelancerDec = project.requirements.filter(
    (r) => r.status === "FREELANCER_DECISION"
  );

  const decisionByKey = new Map(
    project.itemDecisions.map((d) => [d.requirementStableKey, d])
  );

  const risksAccepted = unresolved
    .filter((r) => decisionByKey.get(r.stableKey)?.decision === "accept")
    .map((r) => {
      const d = decisionByKey.get(r.stableKey)!;
      return `- ${r.description} (To be confirmed — ${d.resolutionStatus || "open"}${d.resolutionNote ? `: ${d.resolutionNote}` : ""})`;
    });

  const outOfScope = unresolved
    .filter((r) => decisionByKey.get(r.stableKey)?.decision === "exclude")
    .map((r) => {
      const d = decisionByKey.get(r.stableKey)!;
      return `- ${r.description} (Excluded: ${d.reason || "No reason"})`;
    });

  const outstandingQuestions = unresolved
    .filter((r) => {
      const dec = decisionByKey.get(r.stableKey)?.decision;
      return !dec || dec === "defer";
    })
    .map((r) => {
      const d = decisionByKey.get(r.stableKey);
      return d?.reason
        ? `- ${r.description} (Deferred: ${d.reason})`
        : `- ${r.description} (To be confirmed.)`;
    });

  const budgetLine =
    project.budgetStatus === "stated" && project.budgetMin !== null
      ? `${project.budgetCurrency || "USD"} ${project.budgetMin}${
          project.budgetMax !== null &&
          Number(project.budgetMax) !== Number(project.budgetMin)
            ? ` - ${project.budgetMax}`
            : ""
        }`
      : "To be confirmed.";

  const confirmedLines =
    confirmed.length > 0
      ? confirmed.map((r) => `- ${r.description}`).join("\n")
      : "To be confirmed.";

  const deliverablesLines =
    project.deliverables.length > 0
      ? project.deliverables
          .map(
            (d) =>
              `- [${d.isCompleted ? "x" : " "}] ${d.name}: ${d.description}`
          )
          .join("\n")
      : "To be confirmed.";

  const freelancerLines =
    freelancerDec.length > 0
      ? freelancerDec.map((r) => `- ${r.description}`).join("\n")
      : "To be confirmed.";

  return generatedBriefSchema.parse({
    overview:
      project.publicSummaryApproved ||
      project.publicSummaryDraft ||
      `Project brief for ${project.title || "Untitled project"}.`,
    objectives: confirmedLines,
    scope: confirmedLines,
    confirmedFeatures: confirmedLines,
    pagesScreens: "To be confirmed.",
    functionalRequirements: confirmedLines,
    nonFunctionalRequirements: "",
    designRequirements: "To be confirmed.",
    technologyPreferences: "",
    budget: budgetLine,
    contentResponsibilities: "To be confirmed.",
    deliverables: deliverablesLines,
    timelineAndMilestones: "To be confirmed.",
    clientResponsibilities: "To be confirmed.",
    freelancerResponsibilities: freelancerLines,
    acceptanceCriteria: "All confirmed requirements delivered and verified.",
    risksAccepted:
      risksAccepted.length > 0 ? risksAccepted.join("\n") : "None.",
    outOfScope: outOfScope.length > 0 ? outOfScope.join("\n") : "None.",
    outstandingQuestions:
      outstandingQuestions.length > 0
        ? outstandingQuestions.join("\n")
        : "None.",
  });
}

export async function getOrCreateBrief(db: PrismaClient, projectId: string) {
  const existing = await db.brief.findUnique({
    where: { projectId },
    include: {
      versions: { orderBy: { versionNumber: "desc" } },
    },
  });
  if (existing) return existing;

  const sections = await generateBriefSections(db, projectId);
  return db.brief.create({
    data: {
      projectId,
      draftSectionsJson: sections as unknown as Prisma.InputJsonValue,
      draftVersionNumber: 1,
      isDirty: false,
    },
    include: {
      versions: { orderBy: { versionNumber: "desc" } },
    },
  });
}

export async function saveBriefDraft(
  db: PrismaClient,
  params: {
    projectId: string;
    sections: BriefSections;
    baseVersionNumber: number;
    force?: boolean;
  }
) {
  const validated = generatedBriefSchema.parse(params.sections);

  return db.$transaction(async (tx) => {
    const brief = await tx.brief.findUnique({
      where: { projectId: params.projectId },
    });

    if (!brief) {
      return tx.brief.create({
        data: {
          projectId: params.projectId,
          draftSectionsJson: validated as unknown as Prisma.InputJsonValue,
          draftVersionNumber: 1,
          isDirty: true,
        },
      });
    }

    if (!params.force && brief.draftVersionNumber !== params.baseVersionNumber) {
      throw new BriefConflictError(
        brief.draftVersionNumber,
        brief.draftSectionsJson as BriefSections
      );
    }

    const updated = await tx.brief.update({
      where: { id: brief.id },
      data: {
        draftSectionsJson: validated as unknown as Prisma.InputJsonValue,
        draftVersionNumber: brief.draftVersionNumber + 1,
        isDirty: true,
      },
    });

    // Scope edits return a Brief Ready project to Draft and supersede active BriefConfirmation
    const project = await tx.project.findUnique({
      where: { id: params.projectId },
      select: { status: true },
    });
    if (project?.status === "BRIEF_READY") {
      await tx.briefConfirmation.updateMany({
        where: { projectId: params.projectId, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id: params.projectId },
        data: { status: "DRAFT" },
      });
    }

    return updated;
  });
}

export async function createFormalBriefVersionIfChanged(
  db: PrismaClient,
  projectId: string
) {
  return db.$transaction(async (tx) => {
    const brief = await tx.brief.findUnique({
      where: { projectId },
      include: {
        versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      },
    });
    if (!brief) {
      throw new Error("Brief not initialized.");
    }

    const [deliverables, decisions] = await Promise.all([
      tx.deliverable.findMany({
        where: { projectId, isDeleted: false },
        orderBy: { sortOrder: "asc" },
      }),
      tx.itemDecision.findMany({
        where: { projectId, status: "active" },
        orderBy: { requirementStableKey: "asc" },
      }),
    ]);

    const snapshotJson = {
      sections: brief.draftSectionsJson,
      deliverables: deliverables.map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        status: d.status,
        isCompleted: d.isCompleted,
      })),
      decisions: decisions.map((d) => ({
        requirementStableKey: d.requirementStableKey,
        decision: d.decision,
        reason: d.reason,
        acknowledgedBlocking: d.acknowledgedBlocking,
        resolutionStatus: d.resolutionStatus,
        resolutionNote: d.resolutionNote,
      })),
    };

    const contentHash = computeSnapshotHash(snapshotJson);
    const latest = brief.versions[0];

    if (latest && latest.contentHash === contentHash) {
      await tx.brief.update({
        where: { id: brief.id },
        data: { isDirty: false },
      });
      return { created: false, version: latest };
    }

    const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
    const version = await tx.briefVersion.create({
      data: {
        briefId: brief.id,
        projectId,
        versionNumber: nextVersionNumber,
        contentHash,
        snapshotJson: snapshotJson as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.brief.update({
      where: { id: brief.id },
      data: { isDirty: false },
    });

    return { created: true, version };
  });
}

export async function recordItemDecision(
  db: PrismaClient,
  params: {
    projectId: string;
    requirementStableKey: string;
    decision: DecisionType;
    reason?: string | null;
    acknowledgedBlocking?: boolean;
    resolutionStatus?: ResolutionStatus | null;
    resolutionNote?: string | null;
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const req = await db.requirement.findFirst({
    where: {
      projectId: params.projectId,
      stableKey: params.requirementStableKey,
      isDeleted: false,
      OR: [
        { analysisId: null },
        { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
      ],
    },
  });

  if (!req) {
    throw new BriefConfirmationError(404, "Requirement not found.");
  }

  if (
    (params.decision === "defer" || params.decision === "exclude") &&
    !params.reason?.trim()
  ) {
    throw new BriefConfirmationError(
      400,
      `A written reason is required to ${params.decision} an item.`
    );
  }

  if (
    req.isBlocking &&
    (params.decision === "accept" || params.decision === "defer") &&
    !params.acknowledgedBlocking
  ) {
    throw new BriefConfirmationError(
      400,
      "Blocking items require explicit acknowledgement before accepting or deferring."
    );
  }

  return db.$transaction(async (tx) => {
    await tx.itemDecision.updateMany({
      where: {
        projectId: params.projectId,
        requirementStableKey: params.requirementStableKey,
        status: "active",
      },
      data: {
        status: "superseded",
        supersededAt: now,
      },
    });

    return tx.itemDecision.create({
      data: {
        projectId: params.projectId,
        requirementStableKey: params.requirementStableKey,
        decision: params.decision,
        reason: params.reason?.trim() || null,
        acknowledgedBlocking: Boolean(params.acknowledgedBlocking),
        resolutionStatus:
          params.decision === "accept"
            ? (params.resolutionStatus ?? "open")
            : null,
        resolutionNote: params.resolutionNote?.trim() || null,
        status: "active",
        createdAt: now,
      },
    });
  });
}

export async function confirmBriefReady(
  db: PrismaClient,
  params: {
    projectId: string;
    confirmedByUserId: string;
    clock?: Clock;
  }
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const [unresolvedReqs, activeDecisions] = await Promise.all([
    db.requirement.findMany({
      where: {
        projectId: params.projectId,
        isDeleted: false,
        noLongerDetected: false,
        status: { in: ["UNCLEAR", "MISSING"] },
        OR: [
          { analysisId: null },
          { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
        ],
      },
    }),
    db.itemDecision.findMany({
      where: { projectId: params.projectId, status: "active" },
    }),
  ]);

  const decisionMap = new Map(
    activeDecisions.map((d) => [d.requirementStableKey, d])
  );

  const missingDecisions = unresolvedReqs.filter(
    (r) => !decisionMap.has(r.stableKey)
  );
  if (missingDecisions.length > 0) {
    throw new BriefConfirmationError(
      400,
      `All unresolved items must have a decision before confirmation (${missingDecisions.length} remaining).`
    );
  }

  for (const r of unresolvedReqs) {
    const d = decisionMap.get(r.stableKey)!;
    if (
      r.isBlocking &&
      (d.decision === "accept" || d.decision === "defer") &&
      !d.acknowledgedBlocking
    ) {
      throw new BriefConfirmationError(
        400,
        `Blocking item "${r.description}" requires explicit acknowledgement.`
      );
    }
  }

  // Ensure Brief exists & create/reuse formal BriefVersion
  await getOrCreateBrief(db, params.projectId);
  const { version } = await createFormalBriefVersionIfChanged(
    db,
    params.projectId
  );

  return db.$transaction(async (tx) => {
    await tx.briefConfirmation.updateMany({
      where: { projectId: params.projectId, status: "active" },
      data: { status: "superseded" },
    });

    const confirmation = await tx.briefConfirmation.create({
      data: {
        projectId: params.projectId,
        briefVersionId: version.id,
        confirmedByUserId: params.confirmedByUserId,
        confirmedAt: now,
        decisionsSnapshot: activeDecisions as unknown as Prisma.InputJsonValue,
        status: "active",
      },
    });

    await tx.project.update({
      where: { id: params.projectId },
      data: { status: "BRIEF_READY" },
    });

    // Confirmation ("Brief Ready") closes any active client link
    const activeLinks = await tx.clientLink.findMany({
      where: { projectId: params.projectId, state: { not: "CLOSED" } },
      select: { id: true },
    });
    if (activeLinks.length > 0) {
      const linkIds = activeLinks.map((l) => l.id);
      await tx.clientLink.updateMany({
        where: { id: { in: linkIds } },
        data: { state: "CLOSED", revokedAt: now },
      });
      await tx.clientSession.updateMany({
        where: { clientLinkId: { in: linkIds }, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    return { confirmation, version };
  });
}
