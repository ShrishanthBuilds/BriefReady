import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { generateBriefSections } from "@/lib/brief";
import { BRIEF_SECTION_LABELS, type BriefSections } from "@/lib/brief-types";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";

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
  const format = url.searchParams.get("format") || "markdown";

  const [brief, requirements, deliverables] = await Promise.all([
    prisma.brief.findUnique({ where: { projectId: project.id } }),
    prisma.requirement.findMany({
      where: {
        projectId: project.id,
        isDeleted: false,
        noLongerDetected: false,
        status: "CONFIRMED",
        OR: [{ analysisId: null }, { analysis: { status: "ACTIVE" } }],
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deliverable.findMany({
      where: { projectId: project.id, isDeleted: false },
      orderBy: { sortOrder: "asc" },
    }),
  ]);

  const sections: BriefSections = brief
    ? (brief.draftSectionsJson as unknown as BriefSections)
    : await generateBriefSections(prisma, project.id);

  const safeSlug = (project.title || "briefready-brief")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

  if (format === "json") {
    return new NextResponse(
      JSON.stringify(
        {
          project: {
            id: project.id,
            title: project.title,
            category: project.category,
            status: project.status,
          },
          sections,
          confirmedRequirements: requirements.map((r) => ({
            stableKey: r.stableKey,
            category: r.category,
            description: r.description,
          })),
          deliverables: deliverables.map((d) => ({
            name: d.name,
            description: d.description,
            status: d.status,
            isCompleted: d.isCompleted,
          })),
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeSlug}.json"`,
        },
      }
    );
  }

  if (format === "checklist") {
    const lines: string[] = [
      `# Task Checklist: ${project.title || "Untitled Project"}`,
      "",
      "## Confirmed Requirements",
      ...(requirements.length > 0
        ? requirements.map((r) => `- [ ] **[${r.category}]** ${r.description}`)
        : ["- [ ] No confirmed requirements yet"]),
      "",
      "## Deliverables",
      ...(deliverables.length > 0
        ? deliverables.map(
            (d) =>
              `- [${d.isCompleted ? "x" : " "}] **${d.name}** — ${d.description}`
          )
        : ["- [ ] No deliverables defined"]),
    ];

    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeSlug}-checklist.md"`,
      },
    });
  }

  const mdLines: string[] = [
    `# ${project.title || "Project Brief"}`,
    project.category ? `**Category:** ${project.category}` : "",
    `**Status:** ${project.status}`,
    "",
    ...BRIEF_SECTION_LABELS.flatMap(({ key, label }) => [
      `## ${label}`,
      sections[key] || "To be confirmed.",
      "",
    ]),
  ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  return new NextResponse(mdLines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeSlug}.md"`,
    },
  });
}
