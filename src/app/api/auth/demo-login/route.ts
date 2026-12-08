import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildAuthCookieOptions,
  createUserSession,
} from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { prisma } from "@/lib/db";

const demoLoginSchema = z.object({
  role: z.enum(["FREELANCER", "CLIENT"]),
});

export async function POST(request: Request) {
  if (process.env.DISABLE_DEMO_LOGIN === "1") {
    return NextResponse.json(
      { error: "Quick demo login is disabled." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = demoLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }

  const isClient = parsed.data.role === "CLIENT";
  const email = isClient
    ? "demo.client@briefready.local"
    : "demo.freelancer@briefready.local";
  const name = isClient ? "Demo Client" : "Demo Freelancer";

  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        name,
        role: parsed.data.role,
        passwordHash: hashPassword("DemoPass123!"),
      },
    });
  }

  const { rawToken, rawCsrfToken, session } = await createUserSession(
    prisma,
    user.id
  );

  const response = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    csrfToken: rawCsrfToken,
  });

  response.cookies.set({
    ...buildAuthCookieOptions(session.expiresAt),
    value: rawToken,
  });

  return response;
}
