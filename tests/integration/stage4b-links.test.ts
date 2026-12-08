import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import {
  applyPublicSecurityHeaders,
  createClientLink,
  exchangeClientLinkToken,
  recordIdempotentClientSubmission,
  reopenClientLink,
  resolveClientSession,
} from "@/lib/client-links";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 4b Integration: Client Links, Sessions, Notifications", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-06-25T10:00:00.000Z"));

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("sets required HTTP security headers on public responses", () => {
    const res = applyPublicSecurityHeaders(NextResponse.json({ ok: true }));
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  it("enforces max 5 active sessions (6th revokes oldest), 24h/link-expiry cap, and rejects expired/revoked links", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4b-fl-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: { ownerId: fl.user.id, title: "Link Sessions" },
    });

    // Link expires in 6 hours (< 24h), so session expiresAt must be capped at 6h
    const { link, rawToken } = await createClientLink(prisma, project.id, 6, clock);
    expect(link.tokenHash).not.toBe(rawToken);

    const sessions: string[] = [];
    for (let i = 0; i < 6; i++) {
      clock.advanceBy(1000);
      const ex = await exchangeClientLinkToken(prisma, rawToken, clock);
      expect(ex.ok).toBe(true);
      if (ex.ok) {
        expect(ex.session.expiresAt.getTime()).toBe(link.expiresAt.getTime());
        sessions.push(ex.rawSessionToken);
      }
    }

    // 1st session must have been revoked when 6th was created; 2nd..6th remain valid
    expect(await resolveClientSession(prisma, sessions[0], clock)).toBeNull();
    expect(await resolveClientSession(prisma, sessions[1], clock)).not.toBeNull();
    expect(await resolveClientSession(prisma, sessions[5], clock)).not.toBeNull();

    // Regenerating revokes old link and all its sessions
    const { rawToken: newToken } = await createClientLink(prisma, project.id, 48, clock);
    expect(await resolveClientSession(prisma, sessions[5], clock)).toBeNull();
    const oldReuse = await exchangeClientLinkToken(prisma, rawToken, clock);
    expect(oldReuse.ok).toBe(false);

    // Advance past 48h expiry
    clock.advanceBy(49 * 60 * 60 * 1000);
    const expiredAttempt = await exchangeClientLinkToken(prisma, newToken, clock);
    expect(expiredAttempt.ok).toBe(false);
    if (!expiredAttempt.ok) {
      expect(expiredAttempt.reason).toBe("EXPIRED");
    }
  });

  it("reopening a Brief Ready project supersedes active BriefConfirmation, returns to Draft, and deduplicates notifications", async () => {
    const fl = await registerUser(
      prisma,
      { email: `s4b-reopen-${Date.now()}@example.com`, password: "Password123!", role: "FREELANCER" },
      clock
    );
    const project = await prisma.project.create({
      data: { ownerId: fl.user.id, title: "Confirmed Project", status: "BRIEF_READY" },
    });
    const brief = await prisma.brief.create({
      data: { projectId: project.id, draftSectionsJson: {} },
    });
    const bv = await prisma.briefVersion.create({
      data: {
        briefId: brief.id,
        projectId: project.id,
        versionNumber: 1,
        contentHash: "hash1",
        snapshotJson: {},
      },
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

    const { link } = await reopenClientLink(prisma, project.id, 72, clock);
    expect(link.state).toBe("OPEN");

    const updatedProj = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(updatedProj.status).toBe("DRAFT");

    const updatedConf = await prisma.briefConfirmation.findUniqueOrThrow({ where: { id: conf.id } });
    expect(updatedConf.status).toBe("superseded");

    // Duplicate submissionId creates exactly ONE notification
    const subId = `sub-${Date.now()}`;
    await recordIdempotentClientSubmission(prisma, {
      clientLinkId: link.id,
      projectId: project.id,
      recipientUserId: fl.user.id,
      submissionId: subId,
      notificationMessage: "Answers received",
      resultJson: { ok: true },
    });
    await recordIdempotentClientSubmission(prisma, {
      clientLinkId: link.id,
      projectId: project.id,
      recipientUserId: fl.user.id,
      submissionId: subId,
      notificationMessage: "Answers received",
      resultJson: { ok: true },
    });

    const notifCount = await prisma.notification.count({
      where: { recipientUserId: fl.user.id, submissionId: subId },
    });
    expect(notifCount).toBe(1);
  });
});
