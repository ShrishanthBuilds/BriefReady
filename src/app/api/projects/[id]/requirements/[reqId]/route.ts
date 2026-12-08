import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOwnedRequirement } from "@/lib/ownership";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; reqId: string }> }
) {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id, reqId } = await context.params;
  const requirement = await getOwnedRequirement(prisma, auth.user.id, reqId);
  if (!requirement || requirement.projectId !== id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  return NextResponse.json({ requirement });
}
