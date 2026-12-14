import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendTransactionalEmail } from "@/lib/email";
import { getOwnedProject } from "@/lib/ownership";

const emailLinkSchema = z.object({
  toEmail: z.string().email().max(255),
  subject: z.string().min(1).max(200).optional(),
  message: z.string().min(1).max(4000),
});

export async function POST(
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

  const body = await request.json().catch(() => null);
  const parsed = emailLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide a valid recipient email and message." },
      { status: 400 }
    );
  }

  const result = await sendTransactionalEmail({
    to: parsed.data.toEmail.trim(),
    subject:
      parsed.data.subject?.trim() ||
      `Project clarification request: ${project.title || "BriefReady"}`,
    text: parsed.data.message.trim(),
  });

  if (!result.sent) {
    return NextResponse.json(
      { error: result.error || "Email delivery failed." },
      { status: 503 }
    );
  }

  return NextResponse.json({ ok: true, provider: result.provider });
}
