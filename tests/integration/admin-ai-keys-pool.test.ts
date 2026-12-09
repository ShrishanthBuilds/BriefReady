import { describe, expect, it, vi, afterEach, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { decryptSecret, encryptSecret, hashToken, maskApiKey } from "@/lib/crypto";
import {
  AI_PROVIDER_PRESETS,
  parseCommaSeparatedKeys,
  testProviderApiKey,
} from "@/lib/ai/providers-config";
import { buildDeterministicDemoAnalysis, runAIAnalysis } from "@/lib/ai/provider";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe("Unit: Admin AI Keys Parsing, Encryption, Testing & Multi-Provider Failover", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_API_KEY;
    delete process.env.AI_API_KEYS;
  });

  it("parses and deduplicates comma-separated API keys", () => {
    const parsed = parseCommaSeparatedKeys("gsk_111111, gsk_222222 , gsk_333333\ngsk_222222");
    expect(parsed).toEqual(["gsk_111111", "gsk_222222", "gsk_333333"]);
  });

  it("encrypts/decrypts secrets with AES-256-GCM and masks keys", () => {
    const raw = "gsk_supersecretkey1234";
    const enc = encryptSecret(raw);
    expect(enc).not.toContain(raw);
    expect(decryptSecret(enc)).toBe(raw);
    expect(maskApiKey(raw)).toBe("gsk_...1234");
  });

  it("tests provider API keys against /models", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));

    const okRes = await testProviderApiKey({
      baseUrl: AI_PROVIDER_PRESETS.groq.baseUrl,
      apiKey: "gsk_good",
      model: AI_PROVIDER_PRESETS.groq.defaultModel,
    });
    expect(okRes.ok).toBe(true);

    const badRes = await testProviderApiKey({
      baseUrl: AI_PROVIDER_PRESETS.groq.baseUrl,
      apiKey: "gsk_bad",
      model: AI_PROVIDER_PRESETS.groq.defaultModel,
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.status).toBe(401);
  });

  it("fails over across multiple DB provider candidates (e.g. Groq -> OpenRouter)", async () => {
    const demoPayload = buildDeterministicDemoAnalysis(
      "Build a modern e-commerce website quickly."
    );

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(demoPayload) } }],
          }),
          { status: 200 }
        )
      );

    const result = await runAIAnalysis({
      originalRequest: "Build a modern e-commerce website quickly.",
      dbCandidates: [
        {
          provider: "groq",
          baseUrl: AI_PROVIDER_PRESETS.groq.baseUrl,
          model: AI_PROVIDER_PRESETS.groq.defaultModel,
          apiKey: "gsk_key1",
        },
        {
          provider: "openrouter",
          baseUrl: AI_PROVIDER_PRESETS.openrouter.baseUrl,
          model: AI_PROVIDER_PRESETS.openrouter.defaultModel,
          apiKey: "sk-or-key2",
        },
      ],
    });

    expect(result.isDemo).toBe(false);
    expect(result.provider).toBe("openrouter");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toContain("api.groq.com");
    expect(fetchSpy.mock.calls[1][0]).toContain("openrouter.ai");
  });
});

describe.skipIf(!runDbTests)("Integration: AiProviderKey Persistence", () => {
  const prisma = new PrismaClient();

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("stores encrypted key, keyHint, and test status in AiProviderKey and supports deletion", async () => {
    const raw = `gsk_test_${Date.now()}_abcd`;
    const keyHash = hashToken(`groq:${raw}`);
    const row = await prisma.aiProviderKey.create({
      data: {
        provider: "groq",
        baseUrl: AI_PROVIDER_PRESETS.groq.baseUrl,
        model: AI_PROVIDER_PRESETS.groq.defaultModel,
        encryptedKey: encryptSecret(raw),
        keyHint: maskApiKey(raw),
        keyHash,
        isActive: true,
        lastTestOk: true,
        lastTestStatus: "Connected",
        lastTestedAt: new Date(),
      },
    });

    expect(row.encryptedKey).not.toContain(raw);
    expect(decryptSecret(row.encryptedKey)).toBe(raw);

    await prisma.aiProviderKey.delete({ where: { id: row.id } });
    const gone = await prisma.aiProviderKey.findUnique({ where: { id: row.id } });
    expect(gone).toBeNull();
  });
});
