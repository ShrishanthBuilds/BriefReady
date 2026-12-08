import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { createClientLink, reopenClientLink } from "@/lib/client-links";
import { config } from "@/lib/config";
import { systemClock } from "@/lib/clock";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const links = await prisma.clientLink.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      state: true,
      expiresAt: true,
      revokedAt: true,
      lastOpenedAt: true,
      heldAt: true,
      createdAt: true,
      _count: {
        select: { sessions: true, submissions: true },
      },
    },
  });

  return NextResponse.json({ links });
}

const createLinkSchema = z.object({
  expiresInHours: z.number().int().min(1).max(720).optional(),
  reopen: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  if (!project.publicSummaryApproved || !project.publicSummaryApprovedAt) {
    return NextResponse.json(
      {
        error:
          "Please review and approve the neutral public summary before generating a client link.",
      },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = createLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid link options." }, { status: 400 });
  }

  const hours =
    parsed.data.expiresInHours ?? config.clientLinkDefaultExpiryHours;

  const { link, rawToken } =
    project.status === "BRIEF_READY" || parsed.data.reopen
      ? await reopenClientLink(prisma, project.id, hours)
      : await createClientLink(prisma, project.id, hours);

  const clientUrl = `${config.appUrl}/c/${rawToken}`;

  return NextResponse.json(
    {
      link: {
        id: link.id,
        state: link.state,
        expiresAt: link.expiresAt,
        createdAt: link.createdAt,
      },
      // Shown ONCE at creation; never stored in DB
      clientUrl,
    },
    { status: 201 }
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const now = systemClock.now();
  await prisma.$transaction(async (tx) => {
    const activeLinks = await tx.clientLink.findMany({
      where: { projectId: project.id, revokedAt: null },
      select: { id: true },
    });
    const ids = activeLinks.map((l) => l.id);
    if (ids.length > 0) {
      await tx.clientLink.updateMany({
        where: { id: { in: ids } },
        data: { revokedAt: now, state: "CLOSED" },
      });
      await tx.clientSession.updateMany({
        where: { clientLinkId: { in: ids }, revokedAt: null },
        data: { revokedAt: now },
      });
    }
  });

  return NextResponse.json({ ok: true });
}
