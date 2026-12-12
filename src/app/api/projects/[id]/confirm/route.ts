import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { BriefConfirmationError, confirmBriefReady } from "@/lib/brief";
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

  try {
    const result = await confirmBriefReady(prisma, {
      projectId: project.id,
      confirmedByUserId: auth.user.id,
      // Non-blocking unknowns should not force a manual decision for every item
      autoAcceptNonBlocking: true,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof BriefConfirmationError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Confirmation failed." },
      { status: 500 }
    );
  }
}
