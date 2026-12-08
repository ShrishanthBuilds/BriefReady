import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedProject } from "@/lib/ownership";

const resolveSchema = z.object({
  resolved: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; termId: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id, termId } = await context.params;
  const project = await getOwnedProject(prisma, auth.user.id, id);
  if (!project) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }

  const term = await prisma.vagueTerm.findFirst({
    where: { id: termId, analysis: { projectId: id } },
  });
  if (!term) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const updated = await prisma.vagueTerm.update({
    where: { id: term.id },
    data: {
      resolved: parsed.data.resolved,
      resolvedManually: parsed.data.resolved,
    },
  });

  return NextResponse.json({ vagueTerm: updated });
}
