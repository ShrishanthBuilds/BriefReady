import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";
import { ClientClarificationPanel } from "@/components/projects/ClientClarificationPanel";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    redirect("/login");
  }

  const { id } = await params;
  const isAdmin = auth.user.role === "ADMIN";
  const project = await prisma.project.findFirst({
    where: isAdmin
      ? { id }
      : {
          id,
          OR: [{ ownerId: auth.user.id }, { clientId: auth.user.id }],
        },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      client: { select: { id: true, name: true, email: true } },
      originalRequest: true,
      analyses: {
        orderBy: { version: "desc" },
        include: {
          vagueTerms: { orderBy: { createdAt: "asc" } },
        },
      },
      requirements: {
        where: {
          isDeleted: false,
          OR: [
            { analysisId: null },
            { analysis: { status: { in: ["ACTIVE", "PENDING_REVIEW"] } } },
          ],
        },
        orderBy: { createdAt: "asc" },
        include: {
          evidences: {
            include: { withdrawal: true },
          },
        },
      },
      deliverables: {
        where: { isDeleted: false },
        orderBy: { sortOrder: "asc" },
      },
      questions: {
        orderBy: [
          { essential: "desc" },
          { priority: "asc" },
          { createdAt: "asc" },
        ],
      },
    },
  });

  if (!project) {
    notFound();
  }

  // Client view: NEVER show internal AI analysis, vague terms, or freelancer notes
  if (project.ownerId !== auth.user.id && project.clientId === auth.user.id) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div>
          <Link
            href="/dashboard"
            className="text-sm text-stone-600 hover:text-stone-900"
          >
            &larr; Back to Dashboard
          </Link>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-stone-900">
            {project.title || "Your Project Request"}
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Sent to {project.owner.name || project.owner.email} · Status:{" "}
            {project.status}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Your Submitted Request</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap break-words font-sans text-sm text-stone-800 bg-stone-50 border border-stone-200 rounded-md p-4">
              {project.originalRequest?.content || "No request stored."}
            </pre>
          </CardContent>
        </Card>

        <ClientClarificationPanel projectId={project.id} />
      </div>
    );
  }

  return (
    <ProjectWorkspace
      project={{
        id: project.id,
        title: project.title,
        category: project.category,
        status: project.status,
        clientMobileShared: project.clientMobileShared,
        clientMobileNumber: project.clientMobileNumber,
        publicSummaryDraft: project.publicSummaryDraft,
        publicSummaryApprovedAt: project.publicSummaryApprovedAt
          ? project.publicSummaryApprovedAt.toISOString()
          : null,
        client: project.client,
        originalRequest: project.originalRequest,
        analyses: project.analyses.map((a) => ({
          id: a.id,
          version: a.version,
          status: a.status,
          isDemo: a.isDemo,
          provider: a.provider,
          model: a.model,
          failureCategory: a.failureCategory,
          summaryJson: a.summaryJson as { refinedSummary?: string } | null,
          vagueTerms: a.vagueTerms.map((vt) => ({
            id: vt.id,
            term: vt.term,
            quote: vt.quote,
            explanation: vt.explanation,
            resolved: vt.resolved,
          })),
        })),
        requirements: project.requirements.map((r) => ({
          id: r.id,
          analysisId: r.analysisId,
          stableKey: r.stableKey,
          description: r.description,
          category: r.category,
          explanation: r.explanation,
          status: r.status,
          provenance: r.provenance,
          isBlocking: r.isBlocking,
          noLongerDetected: r.noLongerDetected,
          evidences: r.evidences.map((ev) => ({
            id: ev.id,
            quote: ev.quote,
            matchStart: ev.matchStart,
            matchEnd: ev.matchEnd,
            withdrawal: ev.withdrawal ? { id: ev.withdrawal.id } : null,
          })),
        })),
        deliverables: project.deliverables.map((d) => ({
          id: d.id,
          name: d.name,
          description: d.description,
          status: d.status,
          isCompleted: d.isCompleted,
        })),
        questions: project.questions.map((q) => ({
          id: q.id,
          text: q.text,
          technicalLevel: q.technicalLevel,
          essential: q.essential,
        })),
      }}
    />
  );
}
