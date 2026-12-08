import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedDeliverable, getOwnedProject } from "@/lib/ownership";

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

  const deliverables = await prisma.deliverable.findMany({
    where: { projectId: project.id, isDeleted: false },
    orderBy: { sortOrder: "asc" },
  });
  return NextResponse.json({ deliverables });
}

const createDeliverableSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().min(1).max(1000),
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
  const parsed = createDeliverableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid deliverable." }, { status: 400 });
  }

  const deliverable = await prisma.$transaction(async (tx) => {
    const count = await tx.deliverable.count({
      where: { projectId: project.id },
    });
    const created = await tx.deliverable.create({
      data: {
        projectId: project.id,
        name: parsed.data.name.trim(),
        description: parsed.data.description.trim(),
        sortOrder: count,
      },
    });

    // Adding a deliverable is a scope edit -> resets Brief Ready to Draft
    if (project.status === "BRIEF_READY") {
      await tx.briefConfirmation.updateMany({
        where: { projectId: project.id, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { status: "DRAFT" },
      });
    }

    return created;
  });

  return NextResponse.json({ deliverable }, { status: 201 });
}

const patchDeliverableSchema = z.object({
  deliverableId: z.string().min(1),
  isCompleted: z.boolean().optional(),
  status: z.string().min(1).max(50).optional(),
  name: z.string().min(1).max(200).optional(),
  description: z.string().min(1).max(1000).optional(),
  isDeleted: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = patchDeliverableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid deliverable update." }, { status: 400 });
  }

  const existing = await getOwnedDeliverable(
    prisma,
    auth.user.id,
    parsed.data.deliverableId
  );
  if (!existing || existing.projectId !== id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  // Checklist completion ticks and status changes do NOT reset Brief Ready;
  // removing/renaming scope items DOES reset Brief Ready to Draft.
  const isScopeEdit =
    parsed.data.isDeleted === true ||
    (parsed.data.name !== undefined && parsed.data.name !== existing.name) ||
    (parsed.data.description !== undefined &&
      parsed.data.description !== existing.description);

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.deliverable.update({
      where: { id: existing.id },
      data: {
        isCompleted: parsed.data.isCompleted ?? existing.isCompleted,
        status: parsed.data.status ?? existing.status,
        name: parsed.data.name ?? existing.name,
        description: parsed.data.description ?? existing.description,
        isDeleted: parsed.data.isDeleted ?? existing.isDeleted,
      },
    });

    if (isScopeEdit && existing.project.status === "BRIEF_READY") {
      await tx.briefConfirmation.updateMany({
        where: { projectId: id, status: "active" },
        data: { status: "superseded" },
      });
      await tx.project.update({
        where: { id },
        data: { status: "DRAFT" },
      });
    }

    return row;
  });

  return NextResponse.json({ deliverable: updated });
}
