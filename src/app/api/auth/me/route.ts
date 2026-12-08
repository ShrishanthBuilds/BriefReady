import { NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET() {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  return NextResponse.json({
    user: {
      id: auth.user.id,
      email: auth.user.email,
      name: auth.user.name,
      role: auth.user.role,
    },
  });
}
