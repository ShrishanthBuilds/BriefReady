import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import {
  createFormalBriefVersionIfChanged,
  getOrCreateBrief,
  type BriefSections,
} from "@/lib/brief";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";
import { generateBriefPdf } from "@/lib/pdf";

export async function GET(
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

  const url = new URL(request.url);
  const versionId = url.searchParams.get("versionId");

  let targetVersion = versionId
    ? await prisma.briefVersion.findFirst({
        where: { id: versionId, projectId: project.id },
      })
    : await prisma.briefVersion.findFirst({
        where: { projectId: project.id },
        orderBy: { versionNumber: "desc" },
      });

  if (versionId && !targetVersion) {
    return NextResponse.json({ error: "Brief version not found." }, { status: 404 });
  }

  if (!targetVersion) {
    await getOrCreateBrief(prisma, project.id);
    const created = await createFormalBriefVersionIfChanged(prisma, project.id);
    targetVersion = created.version;
  }

  const confirmation = await prisma.briefConfirmation.findFirst({
    where: {
      projectId: project.id,
      briefVersionId: targetVersion.id,
      status: "active",
    },
    orderBy: { confirmedAt: "desc" },
  });

  const snapshot = targetVersion.snapshotJson as {
    sections: BriefSections;
    deliverables?: Array<{
      name: string;
      description: string;
      status: string;
      isCompleted: boolean;
    }>;
    decisions?: Array<{
      requirementStableKey: string;
      decision: string;
      reason?: string | null;
      resolutionStatus?: string | null;
    }>;
  };

  const pdfBytes = await generateBriefPdf({
    projectTitle: project.title || "Untitled Project Brief",
    projectStatus: project.status,
    versionNumber: targetVersion.versionNumber,
    createdAt: targetVersion.createdAt,
    confirmedAt: confirmation?.confirmedAt ?? null,
    sections: snapshot.sections,
    deliverables: snapshot.deliverables ?? [],
    decisions: snapshot.decisions ?? [],
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="brief-v${targetVersion.versionNumber}.pdf"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
