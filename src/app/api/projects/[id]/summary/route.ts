import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { systemClock } from "@/lib/clock";
import { createClientLink } from "@/lib/client-links";
import { config } from "@/lib/config";

const summarySchema = z.object({
  summary: z.string().min(1).max(4000),
  approve: z.boolean().default(false),
  generateLink: z.boolean().optional().default(false),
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

  const body = await request.json().catch(() => null);
  const parsed = summarySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Public summary cannot be empty." },
      { status: 400 }
    );
  }

  const clean = parsed.data.summary.trim();
  const now = systemClock.now();

  const updated = await prisma.project.update({
    where: { id: project.id },
    data: parsed.data.approve
      ? {
          publicSummaryDraft: clean,
          publicSummaryApproved: clean,
          publicSummaryApprovedAt: now,
        }
      : {
          publicSummaryDraft: clean,
          // Editing the draft requires re-approval before the client sees the change
          publicSummaryApprovedAt: null,
        },
    select: {
      id: true,
      publicSummaryDraft: true,
      publicSummaryApproved: true,
      publicSummaryApprovedAt: true,
    },
  });

  // "Approve & generate link" in a single backend call
  if (parsed.data.approve && parsed.data.generateLink) {
    const { link, rawToken } = await createClientLink(prisma, project.id);
    return NextResponse.json({
      summary: updated,
      link: {
        id: link.id,
        state: link.state,
        expiresAt: link.expiresAt,
        createdAt: link.createdAt,
      },
      clientUrl: rawToken ? `${config.appUrl}/c/${rawToken}` : null,
    });
  }

  return NextResponse.json({ summary: updated });
}
