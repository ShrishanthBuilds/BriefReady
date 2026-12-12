import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import {
  autoAcceptAnalysisIfSafe,
  reviewPendingAnalysis,
} from "@/lib/reanalysis";
import {
  BriefConfirmationError,
  confirmBriefReady,
  generateBriefSections,
  recordItemDecisions,
} from "@/lib/brief";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 7 Integration: Backend Automation", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-08-10T10:00:00.000Z"));
  const prevKey = process.env.AI_API_KEY;

  beforeAll(async () => {
    delete process.env.AI_API_KEY;
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prevKey) process.env.AI_API_KEY = prevKey;
    await prisma.$disconnect();
  });

  async function createProject(title: string) {
    const fl = await registerUser(
      prisma,
      {
        email: `s7-${title.replace(/\W/g, "").toLowerCase()}-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 6)}@example.com`,
        password: "Password123!",
        role: "FREELANCER",
      },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        title,
        publicSummaryApproved: "Approved",
        publicSummaryApprovedAt: clock.now(),
        originalRequest: {
          create: { content: "Build a modern e-commerce website quickly." },
        },
      },
    });
    return { user: fl.user, project };
  }

  it("auto-accepts a safe analysis but keeps flagged analyses in manual review", async () => {
    const { project } = await createProject("Safe Auto Accept");

    const analysis = await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: false,
      clock,
    });
    expect(analysis.status).toBe("PENDING_REVIEW");

    const accepted = await autoAcceptAnalysisIfSafe(prisma, {
      projectId: project.id,
      analysisId: analysis.id,
      clock,
    });
    expect(accepted).toBe(true);

    const acceptedAnalysis = await prisma.analysis.findUniqueOrThrow({
      where: { id: analysis.id },
    });
    expect(acceptedAnalysis.status).toBe("ACTIVE");
    expect(acceptedAnalysis.acceptedAt).not.toBeNull();

    const acceptedProject = await prisma.project.findUniqueOrThrow({
      where: { id: project.id },
    });
    expect(acceptedProject.status).toBe("AWAITING_CLIENT_CLARIFICATION");

    // Flagged analysis must not be auto-accepted
    const flagged = await prisma.analysis.create({
      data: {
        projectId: project.id,
        version: 99,
        status: "PENDING_REVIEW",
        lockVersion: 0,
        summaryJson: {
          reviewFlags: { requiresReview: true, contradictions: 1 },
        },
      },
    });
    const flaggedAccepted = await autoAcceptAnalysisIfSafe(prisma, {
      projectId: project.id,
      analysisId: flagged.id,
      clock,
    });
    expect(flaggedAccepted).toBe(false);
    const stillPending = await prisma.analysis.findUniqueOrThrow({
      where: { id: flagged.id },
    });
    expect(stillPending.status).toBe("PENDING_REVIEW");

    await reviewPendingAnalysis(prisma, {
      projectId: project.id,
      analysisId: flagged.id,
      action: "reject",
      clock,
    });
  });

  it("records bulk decisions atomically and rolls back on an invalid item", async () => {
    const { project } = await createProject("Bulk Decisions");
    await prisma.requirement.createMany({
      data: [
        {
          projectId: project.id,
          stableKey: "bulk-a",
          description: "First unknown",
          category: "scope",
          explanation: "test",
          status: "MISSING",
          provenance: "ai_generated",
          isBlocking: false,
        },
        {
          projectId: project.id,
          stableKey: "bulk-b",
          description: "Second unknown",
          category: "scope",
          explanation: "test",
          status: "MISSING",
          provenance: "ai_generated",
          isBlocking: false,
        },
      ],
    });

    await expect(
      recordItemDecisions(prisma, {
        projectId: project.id,
        decisions: [
          { requirementStableKey: "bulk-a", decision: "accept" },
          { requirementStableKey: "does-not-exist", decision: "accept" },
        ],
        clock,
      })
    ).rejects.toThrow(BriefConfirmationError);

    const afterFailure = await prisma.itemDecision.count({
      where: { projectId: project.id },
    });
    expect(afterFailure).toBe(0);

    const created = await recordItemDecisions(prisma, {
      projectId: project.id,
      decisions: [
        { requirementStableKey: "bulk-a", decision: "accept" },
        { requirementStableKey: "bulk-b", decision: "accept" },
      ],
      clock,
    });
    expect(created).toHaveLength(2);
    const activeCount = await prisma.itemDecision.count({
      where: { projectId: project.id, status: "active" },
    });
    expect(activeCount).toBe(2);
  });

  it("maps extracted requirement categories into the right brief sections", async () => {
    const { project } = await createProject("Brief Sections");
    await prisma.requirement.createMany({
      data: [
        {
          projectId: project.id,
          stableKey: "feature-checkout",
          description: "Checkout with card payments",
          category: "features",
          explanation: "test",
          status: "CONFIRMED",
          provenance: "client_original",
          isBlocking: true,
        },
        {
          projectId: project.id,
          stableKey: "deadline-launch",
          description: "Launch by 2026-10-01",
          category: "deadlines",
          explanation: "test",
          status: "CONFIRMED",
          provenance: "client_original",
          isBlocking: true,
        },
        {
          projectId: project.id,
          stableKey: "client-assets",
          description: "Provide product photos and copy",
          category: "client_responsibilities",
          explanation: "test",
          status: "MISSING",
          provenance: "ai_generated",
          isBlocking: false,
        },
      ],
    });

    const sections = await generateBriefSections(prisma, project.id);
    expect(sections.functionalRequirements).toContain("Checkout with card payments");
    expect(sections.timelineAndMilestones).toContain("Launch by 2026-10-01");
    expect(sections.timelineAndMilestones).not.toBe("To be confirmed.");
    expect(sections.clientResponsibilities).toContain(
      "Provide product photos and copy"
    );
    expect(sections.acceptanceCriteria).toContain("delivered and verified");
  });

  it("auto-accepts remaining non-blocking items at confirmation but still requires blocking acknowledgement", async () => {
    const { user, project } = await createProject("Confirm Automation");
    await prisma.requirement.createMany({
      data: [
        {
          projectId: project.id,
          stableKey: "confirm-nonblocking",
          description: "Nice-to-have extras",
          category: "features",
          explanation: "test",
          status: "MISSING",
          provenance: "ai_generated",
          isBlocking: false,
        },
        {
          projectId: project.id,
          stableKey: "confirm-blocking",
          description: "Legal compliance",
          category: "constraints",
          explanation: "test",
          status: "MISSING",
          provenance: "ai_generated",
          isBlocking: true,
        },
      ],
    });

    // Blocking item still needs a decision
    await expect(
      confirmBriefReady(prisma, {
        projectId: project.id,
        confirmedByUserId: user.id,
        clock,
        autoAcceptNonBlocking: true,
      })
    ).rejects.toThrow(BriefConfirmationError);

    await recordItemDecisions(prisma, {
      projectId: project.id,
      decisions: [
        {
          requirementStableKey: "confirm-blocking",
          decision: "accept",
          acknowledgedBlocking: true,
        },
      ],
      clock,
    });

    const { confirmation } = await confirmBriefReady(prisma, {
      projectId: project.id,
      confirmedByUserId: user.id,
      clock,
      autoAcceptNonBlocking: true,
    });
    expect(confirmation.status).toBe("active");

    const autoDecision = await prisma.itemDecision.findFirst({
      where: {
        projectId: project.id,
        requirementStableKey: "confirm-nonblocking",
        status: "active",
      },
    });
    expect(autoDecision?.decision).toBe("accept");
    expect(autoDecision?.reason).toContain("Auto-accepted");

    const ready = await prisma.project.findUniqueOrThrow({
      where: { id: project.id },
    });
    expect(ready.status).toBe("BRIEF_READY");
  });
});
