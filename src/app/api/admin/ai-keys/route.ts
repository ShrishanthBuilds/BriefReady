import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestAuth } from "@/lib/auth";
import {
  AI_PROVIDER_PRESETS,
  parseCommaSeparatedKeys,
  testProviderApiKey,
  type ProviderPresetId,
} from "@/lib/ai/providers-config";
import { systemClock } from "@/lib/clock";
import { encryptSecret, hashToken, maskApiKey } from "@/lib/crypto";
import { prisma } from "@/lib/db";

async function requireAdmin() {
  const auth = await getRequestAuth(prisma);
  if (!auth) {
    return { error: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }
  if (auth.user.role !== "ADMIN") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { user: auth.user };
}

export async function GET() {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const keys = await prisma.aiProviderKey.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      provider: true,
      baseUrl: true,
      model: true,
      keyHint: true,
      isActive: true,
      lastTestOk: true,
      lastTestStatus: true,
      lastTestedAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ keys, presets: AI_PROVIDER_PRESETS });
}

const addKeysSchema = z.object({
  provider: z.enum([
    "groq",
    "openai",
    "openrouter",
    "gemini",
    "cerebras",
    "together",
    "custom",
  ]),
  baseUrl: z.string().url().optional().or(z.literal("")),
  model: z.string().max(150).optional().or(z.literal("")),
  rawKeys: z.string().min(6).max(20000),
});

export async function POST(request: Request) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const body = await request.json().catch(() => null);
  const parsed = addKeysSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid provider or API keys input." },
      { status: 400 }
    );
  }

  const preset = AI_PROVIDER_PRESETS[parsed.data.provider as ProviderPresetId];
  const baseUrl = (parsed.data.baseUrl?.trim() || preset.baseUrl).replace(/\/$/, "");
  const model = parsed.data.model?.trim() || preset.defaultModel;
  const rawKeys = parseCommaSeparatedKeys(parsed.data.rawKeys);

  if (rawKeys.length === 0) {
    return NextResponse.json(
      { error: "No valid API keys found. Paste keys separated by commas." },
      { status: 400 }
    );
  }

  const now = systemClock.now();
  const results = await Promise.all(
    rawKeys.map(async (rawKey) => {
      const test = await testProviderApiKey({
        baseUrl,
        apiKey: rawKey,
        model,
      });
      const keyHash = hashToken(`${parsed.data.provider}:${rawKey}`);
      const keyHint = maskApiKey(rawKey);
      const encryptedKey = encryptSecret(rawKey);

      const saved = await prisma.aiProviderKey.upsert({
        where: { keyHash },
        update: {
          provider: parsed.data.provider,
          baseUrl,
          model,
          encryptedKey,
          keyHint,
          isActive: test.ok,
          lastTestOk: test.ok,
          lastTestStatus: test.message,
          lastTestedAt: now,
        },
        create: {
          provider: parsed.data.provider,
          baseUrl,
          model,
          encryptedKey,
          keyHint,
          keyHash,
          isActive: test.ok,
          lastTestOk: test.ok,
          lastTestStatus: test.message,
          lastTestedAt: now,
        },
        select: {
          id: true,
          provider: true,
          baseUrl: true,
          model: true,
          keyHint: true,
          isActive: true,
          lastTestOk: true,
          lastTestStatus: true,
          lastTestedAt: true,
        },
      });

      return saved;
    })
  );

  return NextResponse.json({ results }, { status: 201 });
}

export async function DELETE(request: Request) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing key id." }, { status: 400 });
  }

  await prisma.aiProviderKey.deleteMany({
    where: { id },
  });

  return NextResponse.json({ ok: true });
}
