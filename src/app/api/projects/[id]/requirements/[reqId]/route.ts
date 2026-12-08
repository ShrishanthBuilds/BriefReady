import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedRequirement } from "@/lib/ownership";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; reqId: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id, reqId } = await context.params;
  const requirement = await getOwnedRequirement(prisma, auth.user.id, reqId);
  if (!requirement || requirement.projectId !== id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  return NextResponse.json({ requirement });
}

const patchReqSchema = z.object({
  description: z.string().min(1).max(1000).optional(),
  category: z.string().min(1).max(100).optional(),
  explanation: z.string().min(1).max(1000).optional(),
  isBlocking: z.boolean().optional(),
  status: z.enum(["UNCLEAR", "MISSING", "FREELANCER_DECISION"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; reqId: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id, reqId } = await context.params;
  const existing = await getOwnedRequirement(prisma, auth.user.id, reqId);
  if (!existing || existing.projectId !== id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchReqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  }

  // Provenance rule: editing a Confirmed requirement makes it Unclear with provenance freelancer_edited,
  // while keeping original evidence linked. freelancer_edited can NEVER be Confirmed.
  const nextStatus =
    existing.status === "CONFIRMED"
      ? "UNCLEAR"
      : (parsed.data.status ?? existing.status);

  const updated = await prisma.$transaction(async (tx) => {
    const req = await tx.requirement.update({
      where: { id: existing.id },
      data: {
        description: parsed.data.description ?? existing.description,
        category: parsed.data.category ?? existing.category,
        explanation: parsed.data.explanation ?? existing.explanation,
        isBlocking: parsed.data.isBlocking ?? existing.isBlocking,
        status: nextStatus,
        provenance: "freelancer_edited",
      },
      include: { evidences: true },
    });

    if (existing.project.status === "BRIEF_READY") {
      await tx.briefConfirmation.updateMany({
        where: { projectId: id, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id },
        data: { status: "DRAFT" },
      });
    }

    return req;
  });

  return NextResponse.json({ requirement: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; reqId: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id, reqId } = await context.params;
  const existing = await getOwnedRequirement(prisma, auth.user.id, reqId);
  if (!existing || existing.projectId !== id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const updated = await prisma.requirement.update({
    where: { id: existing.id },
    data: { isDeleted: true },
  });

  return NextResponse.json({ requirement: updated });
}
