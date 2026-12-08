import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { createClientLink } from "@/lib/client-links";
import {
  acquireAnalysisLock,
  commitAnalysisWithLock,
  LinkLockedError,
  StaleLockError,
} from "@/lib/locks";
import {
  cancelHoldOrRunningAnalysis,
  detectContradictions,
  reviewPendingAnalysis,
  runLockedReanalysis,
  withdrawClientAnswer,
} from "@/lib/reanalysis";
import { setProjectRating, submitQuestionResponses } from "@/lib/questions";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 4c Integration: Lock Fencing, Re-analysis, Contradictions, Withdrawal", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-07-01T10:00:00.000Z"));
  const prevKey = process.env.AI_API_KEY;

  beforeAll(async () => {
    delete process.env.AI_API_KEY;
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prevKey) process.env.AI_API_KEY = prevKey;
    await prisma.$disconnect();
  });

  it("enforces lockVersion fencing, FakeClock expiry recovery, and HELD_FOR_REVIEW transitions", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4c-lock-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        title: "Lock Fencing",
        publicSummaryApproved: "Approved",
        publicSummaryApprovedAt: clock.now(),
        originalRequest: { create: { content: "Build a modern e-commerce website quickly." } },
      },
    });
    const { link } = await createClientLink(prisma, project.id, 48, clock);
    expect(link.state).toBe("OPEN");

    // Acquire lock #1 with 5s timeout -> link moves to LOCKED_ANALYSIS
    const lock1 = await acquireAnalysisLock(prisma, project.id, "worker-1", clock, 5000);
    expect(lock1.lockVersion).toBe(1);
    const lockedLink = await prisma.clientLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(lockedLink.state).toBe("LOCKED_ANALYSIS");

    // Concurrent acquire before expiry fails
    await expect(
      acquireAnalysisLock(prisma, project.id, "worker-2", clock, 5000)
    ).rejects.toThrow(LinkLockedError);

    // Worker-1 crashes; advance FakeClock past 5s expiry -> worker-2 can recover & acquire lockVersion 2
    clock.advanceBy(6000);
    const lock2 = await acquireAnalysisLock(prisma, project.id, "worker-2", clock, 5000);
    expect(lock2.lockVersion).toBe(2);

    const a1 = await prisma.analysis.create({
      data: { projectId: project.id, version: 1, status: "RUNNING", lockVersion: lock1.lockVersion },
    });
    await expect(
      commitAnalysisWithLock(
        prisma,
        {
          projectId: project.id,
          analysisId: a1.id,
          expectedLockVersion: lock1.lockVersion,
          expectedLockOwnerId: "worker-1",
          targetStatus: "PENDING_REVIEW",
          nextLinkState: "HELD_FOR_REVIEW",
        },
        clock
      )
    ).rejects.toThrow(StaleLockError);

    // Worker-2 commits -> link moves to HELD_FOR_REVIEW
    const a2 = await prisma.analysis.create({
      data: { projectId: project.id, version: 2, status: "RUNNING", lockVersion: lock2.lockVersion },
    });
    await commitAnalysisWithLock(
      prisma,
      {
        projectId: project.id,
        analysisId: a2.id,
        expectedLockVersion: lock2.lockVersion,
        expectedLockOwnerId: "worker-2",
        targetStatus: "PENDING_REVIEW",
        nextLinkState: "HELD_FOR_REVIEW",
      },
      clock
    );
    const heldLink = await prisma.clientLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(heldLink.state).toBe("HELD_FOR_REVIEW");

    // Cancel hold -> rejects a2 and returns link to OPEN
    await cancelHoldOrRunningAnalysis(prisma, project.id, clock);
    const reopenedLink = await prisma.clientLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(reopenedLink.state).toBe("OPEN");
    const rejectedA2 = await prisma.analysis.findUniqueOrThrow({ where: { id: a2.id } });
    expect(rejectedA2.status).toBe("REJECTED");
  });

  it("detects contradictions (conflicting, paraphrased, non-conflicting) and creates neutral follow-up", () => {
    const conflicting = detectContradictions("Website only, no mobile app.", [
      { id: "1", questionText: "Platform?", text: "We need an iOS and Android native mobile app." },
    ]);
    expect(conflicting).toHaveLength(1);
    expect(conflicting[0].followUpQuestion).toContain("Original request");

    const paraphrased = detectContradictions("Guest only, without accounts.", [
      { id: "2", questionText: "Accounts?", text: "Users must register and create accounts." },
    ]);
    expect(paraphrased).toHaveLength(1);

    const nonConflicting = detectContradictions("Build an e-commerce website.", [
      { id: "3", questionText: "Products?", text: "Around 40 handmade ceramic mugs." },
    ]);
    expect(nonConflicting).toHaveLength(0);
  });

  it("runs locked re-analysis with AnalysisAnswer join table and handles answer withdrawal after confirmation", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4c-wd-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: {
        ownerId: fl.user.id,
        title: "Withdrawal Flow",
        status: "DRAFT",
        originalRequest: { create: { content: "Build a modern e-commerce website quickly." } },
      },
    });

    await setProjectRating(prisma, {
      projectId: project.id,
      ratingChoice: "numeric",
      clientTechLevel: 5,
      ratingSource: "client_link",
      clock,
    });

    const q = await prisma.clarificationQuestion.create({
      data: {
        projectId: project.id,
        requirementStableKey: "payments-method",
        text: "How will customers pay?",
        technicalLevel: "none",
        essential: true,
        isCustomFreelancer: true,
      },
    });

    const [answer] = await submitQuestionResponses(prisma, {
      projectId: project.id,
      answerSource: "client_link",
      items: [{ questionId: q.id, action: "text", text: "Stripe credit card payments" }],
      clock,
    });

    const analysis = await runLockedReanalysis(prisma, {
      projectId: project.id,
      lockOwnerId: "worker-re",
      clock,
    });
    expect(analysis.status).toBe("PENDING_REVIEW");

    const joinRows = await prisma.analysisAnswer.findMany({
      where: { analysisId: analysis.id },
    });
    expect(joinRows.map((j) => j.answerId)).toContain(answer.id);

    await reviewPendingAnalysis(prisma, {
      projectId: project.id,
      analysisId: analysis.id,
      action: "accept",
      clock,
    });

    // Attach an Evidence row backed by this answer and confirm brief
    const req = await prisma.requirement.create({
      data: {
        projectId: project.id,
        analysisId: analysis.id,
        stableKey: "payments-method",
        description: "Stripe credit card payments",
        category: "features",
        explanation: "Client answered",
        status: "CONFIRMED",
        provenance: "client_answer",
      },
    });
    await prisma.evidence.create({
      data: {
        requirementId: req.id,
        sourceType: "client_answer",
        answerId: answer.id,
        quote: "Stripe credit card payments",
        normalizedQuote: "Stripe credit card payments",
        matchStart: 0,
        matchEnd: 28,
      },
    });

    const brief = await prisma.brief.create({ data: { projectId: project.id, draftSectionsJson: {} } });
    const bv = await prisma.briefVersion.create({
      data: { briefId: brief.id, projectId: project.id, versionNumber: 1, contentHash: "h1", snapshotJson: {} },
    });
    const conf = await prisma.briefConfirmation.create({
      data: {
        projectId: project.id,
        briefVersionId: bv.id,
        confirmedByUserId: fl.user.id,
        decisionsSnapshot: [],
        status: "active",
      },
    });
    await prisma.project.update({ where: { id: project.id }, data: { status: "BRIEF_READY" } });

    // Withdraw answer -> marks analysis STALE, creates EvidenceWithdrawal, sets req UNCLEAR, supersedes BriefConfirmation, returns to DRAFT
    await withdrawClientAnswer(prisma, {
      projectId: project.id,
      answerId: answer.id,
      clock,
    });

    const staleAnalysis = await prisma.analysis.findUniqueOrThrow({ where: { id: analysis.id } });
    expect(staleAnalysis.status).toBe("STALE");

    const updatedReq = await prisma.requirement.findUniqueOrThrow({
      where: { id: req.id },
      include: { evidences: { include: { withdrawal: true } } },
    });
    expect(updatedReq.status).toBe("UNCLEAR");
    expect(updatedReq.evidences[0].withdrawal).not.toBeNull();

    const updatedProj = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(updatedProj.status).toBe("DRAFT");

    const updatedConf = await prisma.briefConfirmation.findUniqueOrThrow({ where: { id: conf.id } });
    expect(updatedConf.status).toBe("superseded");
  });
});
