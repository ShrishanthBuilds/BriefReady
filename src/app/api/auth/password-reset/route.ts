import { NextResponse } from "next/server";
import { z } from "zod";
import { requestPasswordReset } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  checkRateLimit,
  extractTrustedClientIp,
  PrismaRateLimitStore,
} from "@/lib/rate-limit";

const resetSchema = z.object({
  email: z.string().email().max(255),
});

export async function POST(request: Request) {
  const ip = extractTrustedClientIp(request);
  const rateStore = new PrismaRateLimitStore(prisma);
  const rl = await checkRateLimit(
    rateStore,
    { scope: "auth:password-reset", windowMs: 15 * 60 * 1000, maxRequests: 5 },
    ip
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many password reset requests." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email." }, { status: 400 });
  }

  const result = await requestPasswordReset(prisma, parsed.data.email);
  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}
