import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import {
  loginUser,
  logoutSession,
  registerUser,
  resolveUserSession,
} from "@/lib/auth";
import {
  createClientLink,
  recordIdempotentClientSubmission,
} from "@/lib/client-links";
import {
  acquireAnalysisLock,
  commitAnalysisWithLock,
  StaleLockError,
} from "@/lib/locks";
import { getOwnedProject, getOwnedRequirement } from "@/lib/ownership";
import { checkRateLimit, PrismaRateLimitStore } from "@/lib/rate-limit";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 1 Integration: PostgreSQL", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-06-01T10:00:00.000Z"));

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("enforces ownership on project and nested requirement (user B gets null -> 404)", async () => {
    const a = await registerUser(
      prisma,
      { email: `a-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );
    const b = await registerUser(
      prisma,
      { email: `b-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );

    const project = await prisma.project.create({
      data: {
        ownerId: a.user.id,
        title: "User A Project",
        requirements: {
          create: {
            stableKey: "req-1",
            description: "Landing page",
            category: "pages",
            explanation: "Explicitly requested",
            status: "CONFIRMED",
            provenance: "client_original",
          },
        },
      },
      include: { requirements: true },
    });

    const reqId = project.requirements[0].id;

    expect(await getOwnedProject(prisma, a.user.id, project.id)).not.toBeNull();
    expect(await getOwnedProject(prisma, b.user.id, project.id)).toBeNull();

    expect(await getOwnedRequirement(prisma, a.user.id, reqId)).not.toBeNull();
    expect(await getOwnedRequirement(prisma, b.user.id, reqId)).toBeNull();
  });

  it("register, login (rotates session), logout (invalidates session), stores only token hashes", async () => {
    const email = `auth-${Date.now()}@example.com`;
    const reg = await registerUser(
      prisma,
      { email, password: "Password123!" },
      clock
    );

    const regSessionInDb = await prisma.userSession.findUnique({
      where: { id: reg.session.id },
    });
    expect(regSessionInDb?.tokenHash).not.toBe(reg.rawToken);

    const log = await loginUser(
      prisma,
      { email, password: "Password123!", previousRawToken: reg.rawToken },
      clock
    );
    expect(await resolveUserSession(prisma, reg.rawToken, clock)).toBeNull();
    expect(await resolveUserSession(prisma, log.rawToken, clock)).not.toBeNull();

    await logoutSession(prisma, log.rawToken, clock);
    expect(await resolveUserSession(prisma, log.rawToken, clock)).toBeNull();
  });

  it("stores only SHA-256 hash of client link token and deduplicates submissionId", async () => {
    const u = await registerUser(
      prisma,
      { email: `link-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );
    const project = await prisma.project.create({
      data: { ownerId: u.user.id, title: "Link Test" },
    });

    const { link, rawToken } = await createClientLink(prisma, project.id, 24, clock);
    expect(link.tokenHash).not.toBe(rawToken);

    const first = await recordIdempotentClientSubmission(prisma, {
      clientLinkId: link.id,
      projectId: project.id,
      recipientUserId: u.user.id,
      submissionId: "sub-123",
      notificationMessage: "Client submitted answers",
      resultJson: { accepted: true },
    });
    const second = await recordIdempotentClientSubmission(prisma, {
      clientLinkId: link.id,
      projectId: project.id,
      recipientUserId: u.user.id,
      submissionId: "sub-123",
      notificationMessage: "Client submitted answers",
      resultJson: { accepted: true },
    });

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);

    const count = await prisma.clientSubmission.count({
      where: { clientLinkId: link.id, submissionId: "sub-123" },
    });
    expect(count).toBe(1);
  });

  it("rejects stale lockVersion commits", async () => {
    const u = await registerUser(
      prisma,
      { email: `lock-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );
    const project = await prisma.project.create({
      data: { ownerId: u.user.id, title: "Lock Test" },
    });

    const lock1 = await acquireAnalysisLock(prisma, project.id, "worker-1", clock, 5000);
    const analysis = await prisma.analysis.create({
      data: {
        projectId: project.id,
        version: 1,
        status: "RUNNING",
        lockVersion: lock1.lockVersion,
      },
    });

    // Advance past lock timeout and acquire lock2
    clock.advanceBy(6000);
    await acquireAnalysisLock(prisma, project.id, "worker-2", clock, 5000);

    await expect(
      commitAnalysisWithLock(
        prisma,
        {
          projectId: project.id,
          analysisId: analysis.id,
          expectedLockVersion: lock1.lockVersion,
          expectedLockOwnerId: "worker-1",
          targetStatus: "PENDING_REVIEW",
          nextLinkState: "HELD_FOR_REVIEW",
        },
        clock
      )
    ).rejects.toThrow(StaleLockError);
  });

  it("enforces atomic rate-limit increments in PostgreSQL", async () => {
    const store = new PrismaRateLimitStore(prisma);
    const policy = {
      scope: "test:pg",
      windowMs: 60_000,
      maxRequests: 2,
    };
    const key = `ip-${Date.now()}`;
    const r1 = await checkRateLimit(store, policy, key, clock);
    const r2 = await checkRateLimit(store, policy, key, clock);
    const r3 = await checkRateLimit(store, policy, key, clock);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
  });
});
