import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AuthError, loginUser } from "@/lib/auth";
import { FakeClock } from "@/lib/clock";
import { buildDeterministicDemoAnalysis, runAIAnalysis } from "@/lib/ai/provider";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe("Unit: Multi-API-Key Fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_API_KEY;
    delete process.env.AI_API_KEYS;
  });

  it("falls back to the second API key when the first key fails with 429", async () => {
    process.env.AI_API_KEYS = "sk-key-1, sk-key-2";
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

    const res = await runAIAnalysis({
      originalRequest: "Build a modern e-commerce website quickly.",
    });

    expect(res.isDemo).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const firstAuth = (fetchSpy.mock.calls[0][1]?.headers as Record<string, string>)
      ?.Authorization;
    const secondAuth = (fetchSpy.mock.calls[1][1]?.headers as Record<string, string>)
      ?.Authorization;
    expect(firstAuth).toBe("Bearer sk-key-1");
    expect(secondAuth).toBe("Bearer sk-key-2");
  });
});

describe.skipIf(!runDbTests)("Integration: Admin Gateway Login", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-07-15T10:00:00.000Z"));

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("authenticates configured admin credentials as ADMIN and rejects wrong password", async () => {
    const adminUser = process.env.ADMIN_USERNAME;
    const adminPass = process.env.ADMIN_PASSWORD;
    expect(adminUser).toBeTruthy();
    expect(adminPass).toBeTruthy();

    await expect(
      loginUser(
        prisma,
        { email: adminUser!, password: "wrong-password" },
        clock
      )
    ).rejects.toThrow(AuthError);

    const res = await loginUser(
      prisma,
      { email: adminUser!, password: adminPass! },
      clock
    );
    expect(res.user.role).toBe("ADMIN");
  });
});
