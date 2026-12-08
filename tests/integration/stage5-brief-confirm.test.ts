import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import { createClientLink } from "@/lib/client-links";
import {
  BriefConfirmationError,
  BriefConflictError,
  confirmBriefReady,
  createFormalBriefVersionIfChanged,
  getOrCreateBrief,
  recordItemDecision,
  saveBriefDraft,
} from "@/lib/brief";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 5 Integration: Brief, Checklist, Decisions, Confirmation", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-07-05T10:00:00.000Z"));
  const prevKey = process.env.AI_API_KEY;

  beforeAll(async () => {
    delete process.env.AI_API_KEY;
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prevKey) process.env.AI_API_KEY = prevKey;
    await prisma.$disconnect();
  });

  it("enforces optimistic concurrency, formal version hashing, decisions, Brief Ready link closure, and scope vs checklist rules", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s5-fl-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        title: "Stage 5 Store",
        publicSummaryApproved: "Approved summary",
        publicSummaryApprovedAt: clock.now(),
        originalRequest: { create: { content: "Build a modern e-commerce website quickly." } },
      },
    });

    await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: true,
      clock,
    });

    const { link } = await createClientLink(prisma, project.id, 48, clock);
    expect(link.state).toBe("OPEN");

    const brief = await getOrCreateBrief(prisma, project.id);
    const sections = brief.draftSectionsJson as Record<string, string>;
    expect(sections.budget).toBe("To be confirmed.");

    // Save v2
    const saved = await saveBriefDraft(prisma, {
      projectId: project.id,
      sections: { ...sections, overview: "Updated overview" } as never,
      baseVersionNumber: 1,
    });
    expect(saved.draftVersionNumber).toBe(2);

    // Stale baseVersionNumber=1 throws BriefConflictError
    await expect(
      saveBriefDraft(prisma, {
        projectId: project.id,
        sections: { ...sections, overview: "Stale edit" } as never,
        baseVersionNumber: 1,
      })
    ).rejects.toThrow(BriefConflictError);

    // Formal version deduplication
    const v1 = await createFormalBriefVersionIfChanged(prisma, project.id);
    expect(v1.created).toBe(true);
    const v1Dup = await createFormalBriefVersionIfChanged(prisma, project.id);
    expect(v1Dup.created).toBe(false);

    // Cannot confirm while unresolved items lack decisions
    await expect(
      confirmBriefReady(prisma, {
        projectId: project.id,
        confirmedByUserId: fl.user.id,
        clock,
      })
    ).rejects.toThrow(BriefConfirmationError);

    // Decide all unresolved items
    const unresolved = await prisma.requirement.findMany({
      where: {
        projectId: project.id,
        status: { in: ["UNCLEAR", "MISSING"] },
      },
    });

    // Verify blocking item requires acknowledgement
    const blockingItem = unresolved.find((r) => r.isBlocking);
    if (blockingItem) {
      await expect(
        recordItemDecision(prisma, {
          projectId: project.id,
          requirementStableKey: blockingItem.stableKey,
          decision: "accept",
          acknowledgedBlocking: false,
          clock,
        })
      ).rejects.toThrow(BriefConfirmationError);
    }

    for (const r of unresolved) {
      await recordItemDecision(prisma, {
        projectId: project.id,
        requirementStableKey: r.stableKey,
        decision: "defer",
        reason: "To be finalized in kickoff call",
        acknowledgedBlocking: true,
        clock,
      });
    }

    // Confirm Brief Ready -> closes active client link
    const { confirmation: c1 } = await confirmBriefReady(prisma, {
      projectId: project.id,
      confirmedByUserId: fl.user.id,
      clock,
    });
    expect(c1.status).toBe("active");

    const closedLink = await prisma.clientLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(closedLink.state).toBe("CLOSED");

    const readyProject = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(readyProject.status).toBe("BRIEF_READY");

    // Checklist completion tick does NOT reset Brief Ready
    const deliv = await prisma.deliverable.findFirstOrThrow({ where: { projectId: project.id } });
    await prisma.deliverable.update({
      where: { id: deliv.id },
      data: { isCompleted: true },
    });
    const stillReady = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(stillReady.status).toBe("BRIEF_READY");

    // Scope edit (brief draft save) DOES return to DRAFT & supersede c1
    await saveBriefDraft(prisma, {
      projectId: project.id,
      sections: { ...sections, overview: "Scope changed after confirmation" } as never,
      baseVersionNumber: 2,
    });
    const backToDraft = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(backToDraft.status).toBe("DRAFT");

    const oldConf = await prisma.briefConfirmation.findUniqueOrThrow({ where: { id: c1.id } });
    expect(oldConf.status).toBe("superseded");

    // Re-confirming creates a second BriefConfirmation without overwriting the first
    const { confirmation: c2 } = await confirmBriefReady(prisma, {
      projectId: project.id,
      confirmedByUserId: fl.user.id,
      clock,
    });
    expect(c2.id).not.toBe(c1.id);
    const totalConfs = await prisma.briefConfirmation.count({ where: { projectId: project.id } });
    expect(totalConfs).toBe(2);
  });
});
