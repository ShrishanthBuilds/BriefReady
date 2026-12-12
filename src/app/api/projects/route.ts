import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { config } from "@/lib/config";
import { systemClock } from "@/lib/clock";
import { executeInitialAnalysis } from "@/lib/ai/analyze";
import { autoAcceptAnalysisIfSafe } from "@/lib/reanalysis";

const createProjectSchema = z.object({
  title: z.string().max(200).optional().nullable(),
  category: z.string().max(100).optional().nullable(),
  request: z.string().min(1).max(config.maxRequestLength),
  freelancerId: z.string().min(1).optional().nullable(),
  shareMobileConsent: z.boolean().optional(),
  clientMobileNumber: z.string().max(30).optional().nullable(),
  autoAnalyze: z.boolean().optional().default(false),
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

    const isClient = auth.user.role === "CLIENT";
    let ownerId = auth.user.id;
    let clientId: string | null = null;

    if (isClient) {
      if (!parsed.data.freelancerId) {
        return NextResponse.json(
          { error: "Please select a freelancer." },
          { status: 400 }
        );
      }
      const freelancer = await prisma.user.findFirst({
        where: { id: parsed.data.freelancerId, role: "FREELANCER" },
        select: { id: true },
      });
      if (!freelancer) {
        return NextResponse.json(
          { error: "Selected freelancer not found." },
          { status: 404 }
        );
      }
      ownerId = freelancer.id;
      clientId = auth.user.id;
    }

    const shareMobile = Boolean(parsed.data.shareMobileConsent);
    const mobileNumber = shareMobile
      ? parsed.data.clientMobileNumber?.trim() || null
      : null;

    if (isClient && shareMobile && !mobileNumber) {
      return NextResponse.json(
        { error: "Please enter your mobile number or select No." },
        { status: 400 }
      );
    }

    const project = await prisma.project.create({
      data: {
        ownerId,
        clientId,
        clientMobileShared: shareMobile,
        clientMobileNumber: mobileNumber,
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

    if (isClient) {
      let analysisError: string | null = null;
      try {
        await executeInitialAnalysis(prisma, {
          projectId: project.id,
          autoActivateForClientIntake: true,
        });
      } catch (err) {
        analysisError =
          err instanceof Error ? err.message : "Initial AI analysis failed.";
      }

      await prisma.notification.create({
        data: {
          recipientUserId: ownerId,
          projectId: project.id,
          type: "CLIENT_REQUEST_SUBMITTED",
          message: `New client request received from ${auth.user.name || auth.user.email}.`,
        },
      });

      return NextResponse.json(
        { project, analysisError },
        { status: 201 }
      );
    }

    if (!isClient && parsed.data.autoAnalyze) {
      let analysisError: string | null = null;
      let autoAccepted = false;
      try {
        const analysis = await executeInitialAnalysis(prisma, {
          projectId: project.id,
          autoActivateForClientIntake: false,
        });
        autoAccepted = await autoAcceptAnalysisIfSafe(prisma, {
          projectId: project.id,
          analysisId: analysis.id,
        });
      } catch (err) {
        analysisError =
          err instanceof Error ? err.message : "Initial AI analysis failed.";
      }
      return NextResponse.json(
        { project, analysisError, autoAccepted },
        { status: 201 }
      );
    }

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

  const isClient = auth.user.role === "CLIENT";
  const isAdmin = auth.user.role === "ADMIN";
  const whereClause = isAdmin
    ? {}
    : isClient
      ? { clientId: auth.user.id }
      : { ownerId: auth.user.id };

  const [rawProjects, unreadNotifications] = await Promise.all([
    prisma.project.findMany({
      where: whereClause,
      orderBy: { updatedAt: "desc" },
      include: {
        owner: { select: { id: true, name: true, email: true } },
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
    const holdReminder =
      !isClient &&
      p.clientLinks.some(
        (link) => link.heldAt && link.heldAt.getTime() <= holdCutoff.getTime()
      );
    return {
      id: p.id,
      title: p.title,
      category: p.category,
      status: p.status,
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
      freelancerName: p.owner.name || p.owner.email,
      requirementCount: isClient ? 0 : p._count.requirements,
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
    role: auth.user.role,
    projects,
    counts,
    unreadNotifications,
  });
}
