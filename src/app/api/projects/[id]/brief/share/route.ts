import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { config } from "@/lib/config";
import { generateToken, hashToken } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";

export async function POST(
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

  const activeConfirmation = await prisma.briefConfirmation.findFirst({
    where: { projectId: project.id, status: "active" },
    orderBy: { confirmedAt: "desc" },
  });

  if (!activeConfirmation) {
    return NextResponse.json(
      {
        error:
          'Confirm the brief ("Brief Ready") before generating a shareable sign-off link.',
      },
      { status: 400 }
    );
  }

  const rawToken = generateToken(32);
  await prisma.briefConfirmation.update({
    where: { id: activeConfirmation.id },
    data: { shareTokenHash: hashToken(rawToken) },
  });

  const shareUrl = `${config.appUrl}/brief/${rawToken}`;
  return NextResponse.json({ shareUrl }, { status: 201 });
}
