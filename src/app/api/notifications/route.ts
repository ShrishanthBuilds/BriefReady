import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedNotification } from "@/lib/ownership";

export async function GET() {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { recipientUserId: auth.user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        project: {
          select: { id: true, title: true, status: true },
        },
      },
    }),
    prisma.notification.count({
      where: { recipientUserId: auth.user.id, isRead: false },
    }),
  ]);

  return NextResponse.json({ notifications, unreadCount });
}

const markReadSchema = z.object({
  notificationId: z.string().optional(),
  markAll: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (parsed.data.markAll) {
    await prisma.notification.updateMany({
      where: { recipientUserId: auth.user.id, isRead: false },
      data: { isRead: true },
    });
    return NextResponse.json({ ok: true });
  }

  if (!parsed.data.notificationId) {
    return NextResponse.json({ error: "notificationId required." }, { status: 400 });
  }

  const owned = await getOwnedNotification(
    prisma,
    auth.user.id,
    parsed.data.notificationId
  );
  if (!owned) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const updated = await prisma.notification.update({
    where: { id: owned.id },
    data: { isRead: true },
  });

  return NextResponse.json({ notification: updated });
}
