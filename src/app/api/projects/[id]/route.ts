import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;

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
        orderBy: [{ essential: "desc" }, { priority: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  // If the requester is the client (not the freelancer owner), strip all internal analysis/notes
  if (project.ownerId !== auth.user.id && project.clientId === auth.user.id) {
    return NextResponse.json({
      viewerRole: "CLIENT",
      project: {
        id: project.id,
        title: project.title,
        category: project.category,
        status: project.status,
        freelancerName: project.owner.name || project.owner.email,
        originalRequest: project.originalRequest,
        clientMobileShared: project.clientMobileShared,
        createdAt: project.createdAt,
      },
    });
  }

  return NextResponse.json({
    viewerRole: "FREELANCER",
    project,
  });
}
