import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { generatedBriefSchema } from "@/lib/ai/schemas";
import {
  BriefConflictError,
  createFormalBriefVersionIfChanged,
  generateBriefSections,
  getOrCreateBrief,
  saveBriefDraft,
} from "@/lib/brief";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";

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

  const [brief, confirmations] = await Promise.all([
    getOrCreateBrief(prisma, project.id),
    prisma.briefConfirmation.findMany({
      where: { projectId: project.id },
      orderBy: { confirmedAt: "desc" },
    }),
  ]);

  return NextResponse.json({
    projectStatus: project.status,
    brief,
    confirmations,
  });
}

const patchBriefSchema = z.object({
  sections: generatedBriefSchema,
  baseVersionNumber: z.number().int().min(1),
  force: z.boolean().optional(),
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
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid brief sections." }, { status: 400 });
  }

  try {
    const updated = await saveBriefDraft(prisma, {
      projectId: project.id,
      sections: parsed.data.sections,
      baseVersionNumber: parsed.data.baseVersionNumber,
      force: parsed.data.force,
    });
    return NextResponse.json({ brief: updated });
  } catch (err) {
    if (err instanceof BriefConflictError) {
      return NextResponse.json(
        {
          error: err.message,
          latestVersionNumber: err.latestVersionNumber,
          latestSections: err.latestSections,
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Failed to save brief." }, { status: 500 });
  }
}

const postBriefSchema = z.object({
  action: z.enum(["save_version", "regenerate"]),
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
  const parsed = postBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  }

  if (parsed.data.action === "regenerate") {
    const sections = await generateBriefSections(prisma, project.id);
    const current = await getOrCreateBrief(prisma, project.id);
    const updated = await saveBriefDraft(prisma, {
      projectId: project.id,
      sections,
      baseVersionNumber: current.draftVersionNumber,
      force: true,
    });
    return NextResponse.json({ brief: updated });
  }

  const result = await createFormalBriefVersionIfChanged(prisma, project.id);
  return NextResponse.json(result, { status: result.created ? 201 : 200 });
}
