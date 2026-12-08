import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ratingInputSchema, setProjectRating } from "@/lib/questions";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const project = await prisma.project.findFirst({
    where: {
      id,
      OR: [{ ownerId: auth.user.id }, { clientId: auth.user.id }],
    },
    select: { id: true, ownerId: true, clientId: true },
  });

  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = ratingInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid technical comfort rating.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const isFreelancer = project.ownerId === auth.user.id;
  const ratingSource = isFreelancer
    ? "entered_by_freelancer_for_client"
    : "client_link";

  const updated = await setProjectRating(prisma, {
    projectId: project.id,
    ratingChoice: parsed.data.ratingChoice,
    clientTechLevel:
      parsed.data.ratingChoice === "numeric"
        ? (parsed.data.clientTechLevel as number)
        : null,
    ratingSource,
  });

  return NextResponse.json({
    rating: {
      ratingChoice: updated.ratingChoice,
      clientTechLevel: updated.clientTechLevel,
      ratingSource: updated.ratingSource,
      ratingUpdatedAt: updated.ratingUpdatedAt,
    },
  });
}
