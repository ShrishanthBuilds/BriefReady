import type { AnalysisStatus, ClientLinkState, PrismaClient } from "@prisma/client";
import { Clock, systemClock } from "./clock";
import { config } from "./config";

export class StaleLockError extends Error {
  constructor(message = "Stale or invalid analysis lockVersion") {
    super(message);
    this.name = "StaleLockError";
  }
}

export class LinkLockedError extends Error {
  constructor(message = "Project already has an active analysis lock") {
    super(message);
    this.name = "LinkLockedError";
  }
}

export interface LockAcquireResult {
  lockOwnerId: string;
  lockVersion: number;
  lockExpiresAt: Date;
}

export async function acquireAnalysisLock(
  db: PrismaClient,
  projectId: string,
  lockOwnerId: string,
  clock: Clock = systemClock,
  timeoutMs: number = config.analysisLockTimeoutMs
): Promise<LockAcquireResult> {
  const now = clock.now();
  const lockExpiresAt = new Date(now.getTime() + timeoutMs);

  return db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        lockOwnerId: true,
        lockVersion: true,
        lockExpiresAt: true,
      },
    });

    if (!project) {
      throw new Error(`Project ${projectId} not found`);
    }

    const lockStillValid =
      project.lockOwnerId !== null &&
      project.lockExpiresAt !== null &&
      project.lockExpiresAt.getTime() > now.getTime();

    if (lockStillValid) {
      throw new LinkLockedError();
    }

    const nextVersion = project.lockVersion + 1;

    const updated = await tx.project.updateMany({
      where: {
        id: projectId,
        lockVersion: project.lockVersion,
      },
      data: {
        lockOwnerId,
        lockVersion: nextVersion,
        lockExpiresAt,
      },
    });

    if (updated.count !== 1) {
      throw new StaleLockError("Concurrent lock acquisition detected");
    }

    // Move any OPEN client link for this project to LOCKED_ANALYSIS
    await tx.clientLink.updateMany({
      where: {
        projectId,
        state: "OPEN",
        revokedAt: null,
      },
      data: {
        state: "LOCKED_ANALYSIS",
      },
    });

    return {
      lockOwnerId,
      lockVersion: nextVersion,
      lockExpiresAt,
    };
  });
}

export async function commitAnalysisWithLock<T>(
  db: PrismaClient,
  params: {
    projectId: string;
    analysisId: string;
    expectedLockVersion: number;
    expectedLockOwnerId: string;
    targetStatus: AnalysisStatus;
    nextLinkState: ClientLinkState;
  },
  clock: Clock = systemClock,
  onCommit?: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>
): Promise<T | undefined> {
  const now = clock.now();

  return db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: params.projectId },
      select: {
        lockVersion: true,
        lockOwnerId: true,
        lockExpiresAt: true,
      },
    });

    if (!project) {
      throw new StaleLockError("Project not found");
    }

    if (
      project.lockVersion !== params.expectedLockVersion ||
      project.lockOwnerId !== params.expectedLockOwnerId ||
      !project.lockExpiresAt ||
      project.lockExpiresAt.getTime() <= now.getTime()
    ) {
      throw new StaleLockError(
        `Lock mismatch or expired (expected v${params.expectedLockVersion}, got v${project.lockVersion})`
      );
    }

    const result = onCommit ? await onCommit(tx) : undefined;

    await tx.analysis.update({
      where: { id: params.analysisId },
      data: {
        status: params.targetStatus,
      },
    });

    await tx.project.update({
      where: { id: params.projectId },
      data: {
        lockOwnerId: null,
        lockExpiresAt: null,
      },
    });

    await tx.clientLink.updateMany({
      where: {
        projectId: params.projectId,
        state: "LOCKED_ANALYSIS",
        revokedAt: null,
      },
      data: {
        state: params.nextLinkState,
        heldAt: params.nextLinkState === "HELD_FOR_REVIEW" ? now : null,
      },
    });

    return result;
  });
}

export async function cancelAnalysisLock(
  db: PrismaClient,
  projectId: string,
  clock: Clock = systemClock
): Promise<{ lockVersion: number }> {
  const now = clock.now();
  return db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: { lockVersion: true },
    });
    if (!project) {
      throw new Error(`Project ${projectId} not found`);
    }
    const nextVersion = project.lockVersion + 1;
    await tx.project.update({
      where: { id: projectId },
      data: {
        lockVersion: nextVersion,
        lockOwnerId: null,
        lockExpiresAt: null,
      },
    });
    await tx.clientLink.updateMany({
      where: {
        projectId,
        state: "LOCKED_ANALYSIS",
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        state: "OPEN",
      },
    });
    return { lockVersion: nextVersion };
  });
}
