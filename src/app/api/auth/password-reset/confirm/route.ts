import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashPassword, hashToken } from "@/lib/crypto";
import { systemClock } from "@/lib/clock";

const confirmResetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = confirmResetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input." }, { status: 400 });
    }

    const { token, password } = parsed.data;
    const tokenHash = hashToken(token);

    const resetToken = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!resetToken) {
      return NextResponse.json({ error: "Invalid or expired reset token." }, { status: 400 });
    }

    if (resetToken.usedAt !== null) {
      return NextResponse.json({ error: "This reset link has already been used." }, { status: 400 });
    }

    if (resetToken.expiresAt.getTime() <= systemClock.now().getTime()) {
      return NextResponse.json({ error: "This reset link has expired." }, { status: 400 });
    }

    const passwordHash = hashPassword(password);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: resetToken.userId },
        data: { passwordHash },
      }),
      prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { usedAt: systemClock.now() },
      }),
      prisma.userSession.deleteMany({
        where: { userId: resetToken.userId },
      }),
    ]);

    return NextResponse.json({ ok: true, message: "Password has been reset. You can now log in." });
  } catch (error) {
    console.error("Password reset confirm error:", error);
    return NextResponse.json({ error: "Failed to reset password." }, { status: 500 });
  }
}