import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { config } from "@/lib/config";
import { systemClock } from "@/lib/clock";

const createProjectSchema = z.object({
  title: z.string().max(200).optional().nullable(),
  category: z.string().max(100).optional().nullable(),
  request: z.string().min(1).max(config.maxRequestLength),
});

export async function POST(request: Request) {
  try {
    const auth = await getRequestAuth(prisma);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const project = await prisma.project.create({
      data: {
        ownerId: auth.user.id,
        title: parsed.data.title?.trim() || null,
        category: parsed.data.category?.trim() || null,
        status: "DRAFT",
        originalRequest: {
          create: {
            content: parsed.data.request,
          },
        },
      },
      include: {
        originalRequest: true,
      },
    });

    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    console.error("Create project error:", error);
    return NextResponse.json(
      { error: "Failed to create project." },
      { status: 500 }
    );
  }
}

export async function GET() {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const now = systemClock.now();
  const holdThresholdMs = config.holdReminderDays * 24 * 60 * 60 * 1000;
  const holdCutoff = new Date(now.getTime() - holdThresholdMs);

  const [rawProjects, unreadNotifications] = await Promise.all([
    prisma.project.findMany({
      where: { ownerId: auth.user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        originalRequest: {
          select: { id: true, createdAt: true },
        },
        clientLinks: {
          where: { state: "HELD_FOR_REVIEW", revokedAt: null },
          select: { id: true, heldAt: true },
        },
        _count: {
          select: {
            requirements: true,
            questions: true,
            answers: true,
            notifications: { where: { isRead: false } },
          },
        },
      },
    }),
    prisma.notification.count({
      where: { recipientUserId: auth.user.id, isRead: false },
    }),
  ]);

  const projects = rawProjects.map((p) => {
    const holdReminder = p.clientLinks.some(
      (link) => link.heldAt && link.heldAt.getTime() <= holdCutoff.getTime()
    );
    return {
      id: p.id,
      title: p.title,
      category: p.category,
      status: p.status,
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
      requirementCount: p._count.requirements,
      questionCount: p._count.questions,
      answerCount: p._count.answers,
      unreadNotificationCount: p._count.notifications,
      holdReminder,
    };
  });

  const counts = {
    total: projects.length,
    draft: projects.filter((p) => p.status === "DRAFT").length,
    awaitingClient: projects.filter(
      (p) => p.status === "AWAITING_CLIENT_CLARIFICATION"
    ).length,
    answersReceived: projects.filter((p) => p.status === "ANSWERS_RECEIVED")
      .length,
    ready: projects.filter((p) => p.status === "BRIEF_READY").length,
  };

  return NextResponse.json({
    projects,
    counts,
    unreadNotifications,
  });
}
