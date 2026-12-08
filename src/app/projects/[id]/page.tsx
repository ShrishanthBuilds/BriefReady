import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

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
  const project = await prisma.project.findFirst({
    where: { id, ownerId: auth.user.id },
    include: {
      originalRequest: true,
    },
  });

  if (!project) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/dashboard"
            className="text-sm text-stone-600 hover:text-stone-900"
          >
            &larr; Back to Dashboard
          </Link>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-stone-900">
            {project.title || "Untitled project"}
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {project.category || "Uncategorized"} · Status: {project.status}
          </p>
        </div>
        <Button variant="outline" disabled>
          AI Analysis (Stage 3)
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Original Client Request</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="whitespace-pre-wrap break-words font-sans text-sm text-stone-800 bg-stone-50 border border-stone-200 rounded-md p-4">
            {project.originalRequest?.content || "No request stored."}
          </pre>
        </CardContent>
      </Card>
    </div>
  );
}
