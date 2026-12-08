import { notFound, redirect } from "next/navigation";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { BriefEditorPanel } from "@/components/projects/BriefEditorPanel";

export default async function ProjectBriefPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    redirect("/login");
  }

  const { id } = await params;
  const project = await prisma.project.findFirst({
    where: { id, ownerId: auth.user.id },
    include: {
      requirements: {
        where: {
          isDeleted: false,
          noLongerDetected: false,
          status: { in: ["UNCLEAR", "MISSING"] },
          OR: [
            { analysisId: null },
            { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
          ],
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!project) {
    notFound();
  }

  return (
    <BriefEditorPanel
      projectId={project.id}
      projectTitle={project.title}
      initialStatus={project.status}
      unresolvedRequirements={project.requirements.map((r) => ({
        id: r.id,
        stableKey: r.stableKey,
        description: r.description,
        status: r.status as "UNCLEAR" | "MISSING",
        isBlocking: r.isBlocking,
      }))}
    />
  );
}
