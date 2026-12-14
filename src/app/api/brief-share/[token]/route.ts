import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyOriginHeader } from "@/lib/auth";
import { applyPublicSecurityHeaders } from "@/lib/client-links";
import { systemClock } from "@/lib/clock";
import { hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

const signOffSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  note: z.string().trim().max(1000).optional().nullable(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const ip = extractTrustedClientIp(request);
  const store = new PrismaRateLimitStore(prisma);
  const rl = await checkRateLimit(
    store,
    { scope: "brief:share:get", windowMs: 60_000, maxRequests: 60 },
    ip
  );
  if (!rl.allowed) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Too many requests." }, { status: 429 })
    );
  }

  const confirmation = await prisma.briefConfirmation.findFirst({
    where: { shareTokenHash: hashToken(token), status: "active" },
    include: {
      project: {
        select: {
          id: true,
          title: true,
          category: true,
          deliverables: {
            where: { isDeleted: false },
            orderBy: { sortOrder: "asc" },
            select: { id: true, name: true, description: true, status: true, isCompleted: true },
          },
        },
      },
      briefVersion: {
        select: { versionNumber: true, snapshotJson: true, createdAt: true },
      },
    },
  });

  if (!confirmation) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Confirmed brief link not found or superseded." }, { status: 404 })
    );
  }

  return applyPublicSecurityHeaders(
    NextResponse.json({
      project: confirmation.project,
      briefVersion: confirmation.briefVersion,
      confirmedAt: confirmation.confirmedAt,
      clientSignedOffAt: confirmation.clientSignedOffAt,
      clientSignOffName: confirmation.clientSignOffName,
      clientSignOffNote: confirmation.clientSignOffNote,
    })
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  if (!verifyOriginHeader(request)) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Invalid origin." }, { status: 403 })
    );
  }

  const { token } = await context.params;
  const ip = extractTrustedClientIp(request);
  const store = new PrismaRateLimitStore(prisma);
  const rl = await checkRateLimit(
    store,
    { scope: "brief:share:signoff", windowMs: 60_000, maxRequests: 15 },
    ip
  );
  if (!rl.allowed) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Too many requests." }, { status: 429 })
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = signOffSchema.safeParse(body);
  if (!parsed.success) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Please enter your name to sign off." }, { status: 400 })
    );
  }

  const confirmation = await prisma.briefConfirmation.findFirst({
    where: { shareTokenHash: hashToken(token), status: "active" },
    include: {
      project: { select: { id: true, ownerId: true, title: true } },
    },
  });

  if (!confirmation) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "Confirmed brief link not found or superseded." }, { status: 404 })
    );
  }

  if (confirmation.clientSignedOffAt) {
    return applyPublicSecurityHeaders(
      NextResponse.json({ error: "This brief has already been signed off." }, { status: 409 })
    );
  }

  const now = systemClock.now();
  const updated = await prisma.briefConfirmation.update({
    where: { id: confirmation.id },
    data: {
      clientSignedOffAt: now,
      clientSignOffName: parsed.data.name,
      clientSignOffNote: parsed.data.note || null,
    },
  });

  await prisma.notification.create({
    data: {
      recipientUserId: confirmation.project.ownerId,
      projectId: confirmation.project.id,
      type: "CLIENT_BRIEF_SIGNOFF",
      message: `${parsed.data.name} signed off on the confirmed brief for "${confirmation.project.title || "Untitled Project"}".`,
    },
  });

  return applyPublicSecurityHeaders(
    NextResponse.json({
      ok: true,
      clientSignedOffAt: updated.clientSignedOffAt,
      clientSignOffName: updated.clientSignOffName,
      clientSignOffNote: updated.clientSignOffNote,
    })
  );
}
