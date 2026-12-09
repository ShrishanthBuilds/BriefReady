import type { PrismaClient } from "@prisma/client";

/**
 * Sends an in-app notification to all ADMIN users when an AI analysis,
 * re-analysis, or provider key fails. Never throws so it cannot mask
 * the primary failure path.
 */
export async function notifyAdminsOfFailure(
  db: PrismaClient,
  params: {
    projectId: string;
    type: string;
    message: string;
  }
): Promise<void> {
  try {
    const admins = await db.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });

    if (admins.length === 0) {
      return;
    }

    const safeMessage = params.message.slice(0, 1000);

    await db.notification.createMany({
      data: admins.map((admin) => ({
        recipientUserId: admin.id,
        projectId: params.projectId,
        type: params.type,
        message: safeMessage,
        isRead: false,
      })),
    });
  } catch {
    // Non-blocking: admin notification failure must not mask the original error.
  }
}
