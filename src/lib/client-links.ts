import type { Prisma, PrismaClient } from "@prisma/client";
import { Clock, systemClock } from "./clock";
import { config } from "./config";
import { constantTimeEqual, generateToken, hashToken } from "./crypto";

const CLIENT_SESSION_MAX_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_ACTIVE_SESSIONS_PER_LINK = 5;

export async function createClientLink(
  db: PrismaClient,
  projectId: string,
  expiresInHours: number = config.clientLinkDefaultExpiryHours,
  clock: Clock = systemClock
) {
  const now = clock.now();
  const rawToken = generateToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + expiresInHours * 60 * 60 * 1000);

  const link = await db.$transaction(async (tx) => {
    // Revoke any previous non-revoked links and their sessions
    const oldLinks = await tx.clientLink.findMany({
      where: { projectId, revokedAt: null },
      select: { id: true },
    });

    if (oldLinks.length > 0) {
      const oldIds = oldLinks.map((l) => l.id);
      await tx.clientLink.updateMany({
        where: { id: { in: oldIds } },
        data: { revokedAt: now, state: "CLOSED" },
      });
      await tx.clientSession.updateMany({
        where: { clientLinkId: { in: oldIds }, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    const created = await tx.clientLink.create({
      data: {
        projectId,
        tokenHash,
        state: "OPEN",
        expiresAt,
      },
    });

    await tx.project.update({
      where: { id: projectId },
      data: { status: "AWAITING_CLIENT_CLARIFICATION" },
    });

    return created;
  });

  // Raw token is returned ONCE at creation and never stored in DB
  return { link, rawToken };
}

export async function exchangeClientLinkToken(
  db: PrismaClient,
  rawToken: string,
  clock: Clock = systemClock
) {
  const now = clock.now();
  const candidateHash = hashToken(rawToken);

  const link = await db.clientLink.findUnique({
    where: { tokenHash: candidateHash },
  });

  if (!link || !constantTimeEqual(link.tokenHash, candidateHash)) {
    return { ok: false as const, reason: "INVALID_TOKEN" as const };
  }
  if (link.revokedAt !== null) {
    return { ok: false as const, reason: "REVOKED" as const };
  }
  if (link.expiresAt.getTime() <= now.getTime()) {
    return { ok: false as const, reason: "EXPIRED" as const };
  }
  if (link.state === "CLOSED") {
    return { ok: false as const, reason: "CLOSED" as const };
  }

  const maxSessionExpiry = new Date(now.getTime() + CLIENT_SESSION_MAX_TTL_MS);
  const sessionExpiresAt =
    link.expiresAt.getTime() < maxSessionExpiry.getTime()
      ? link.expiresAt
      : maxSessionExpiry;

  const rawSessionToken = generateToken(32);
  const rawCsrfToken = generateToken(32);

  const session = await db.$transaction(async (tx) => {
    const activeSessions = await tx.clientSession.findMany({
      where: {
        clientLinkId: link.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: "asc" },
    });

    // Enforce max 5 active sessions per link; revoke oldest when full
    if (activeSessions.length >= MAX_ACTIVE_SESSIONS_PER_LINK) {
      const toRevokeCount = activeSessions.length - MAX_ACTIVE_SESSIONS_PER_LINK + 1;
      const toRevokeIds = activeSessions.slice(0, toRevokeCount).map((s) => s.id);
      await tx.clientSession.updateMany({
        where: { id: { in: toRevokeIds } },
        data: { revokedAt: now },
      });
    }

    await tx.clientLink.update({
      where: { id: link.id },
      data: { lastOpenedAt: now },
    });

    return tx.clientSession.create({
      data: {
        clientLinkId: link.id,
        tokenHash: hashToken(rawSessionToken),
        csrfTokenHash: hashToken(rawCsrfToken),
        expiresAt: sessionExpiresAt,
      },
    });
  });

  return {
    ok: true as const,
    link,
    session,
    rawSessionToken,
    rawCsrfToken,
  };
}

export async function recordIdempotentClientSubmission(
  db: PrismaClient,
  params: {
    clientLinkId: string;
    projectId: string;
    recipientUserId: string;
    submissionId: string;
    notificationMessage: string;
    resultJson: Prisma.InputJsonValue;
  }
) {
  return db.$transaction(async (tx) => {
    const existing = await tx.clientSubmission.findUnique({
      where: {
        clientLinkId_submissionId: {
          clientLinkId: params.clientLinkId,
          submissionId: params.submissionId,
        },
      },
    });

    if (existing) {
      return { deduplicated: true, submission: existing };
    }

    const submission = await tx.clientSubmission.create({
      data: {
        clientLinkId: params.clientLinkId,
        submissionId: params.submissionId,
        resultJson: params.resultJson,
      },
    });

    await tx.notification.upsert({
      where: {
        recipientUserId_submissionId: {
          recipientUserId: params.recipientUserId,
          submissionId: params.submissionId,
        },
      },
      update: {},
      create: {
        recipientUserId: params.recipientUserId,
        projectId: params.projectId,
        submissionId: params.submissionId,
        type: "CLIENT_ANSWERS_SUBMITTED",
        message: params.notificationMessage,
      },
    });

    await tx.project.update({
      where: { id: params.projectId },
      data: { status: "ANSWERS_RECEIVED" },
    });

    return { deduplicated: false, submission };
  });
}
