import { describe, expect, it } from "vitest";
import { FakeClock } from "@/lib/clock";
import {
  constantTimeEqual,
  generateToken,
  hashPassword,
  hashRateLimitKey,
  hashToken,
  verifyPassword,
} from "@/lib/crypto";
import {
  buildAuthCookieOptions,
  verifyOriginHeader,
  verifySessionCsrf,
} from "@/lib/auth";
import {
  checkRateLimit,
  extractTrustedClientIp,
  InMemoryRateLimitStore,
} from "@/lib/rate-limit";

describe("Stage 1 Unit: Crypto, Tokens, Cookies, CSRF", () => {
  it("generates >= 32-byte random tokens and stores only SHA-256 hash", () => {
    const raw = generateToken(32);
    const decoded = Buffer.from(raw, "base64url");
    expect(decoded.length).toBeGreaterThanOrEqual(32);

    const hashed = hashToken(raw);
    expect(hashed).toMatch(/^[a-f0-9]{64}$/);
    expect(hashed).not.toBe(raw);
    expect(constantTimeEqual(hashed, hashToken(raw))).toBe(true);
    expect(constantTimeEqual(hashed, hashToken(generateToken(32)))).toBe(false);
  });

  it("rejects token lengths under 32 bytes", () => {
    expect(() => generateToken(16)).toThrow();
  });

  it("hashes and verifies passwords with scrypt", () => {
    const hash = hashPassword("correct-horse-battery-staple");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("builds httpOnly auth cookies", () => {
    const opts = buildAuthCookieOptions(new Date(Date.now() + 3600_000));
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("lax");
    expect(opts.path).toBe("/");
  });

  it("verifies CSRF token and Origin header", () => {
    const rawCsrf = generateToken(32);
    const csrfHash = hashToken(rawCsrf);

    const validReq = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "x-csrf-token": rawCsrf,
      },
    });
    expect(verifyOriginHeader(validReq)).toBe(true);
    expect(verifySessionCsrf(validReq, csrfHash)).toBe(true);

    const missingCsrfReq = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(verifySessionCsrf(missingCsrfReq, csrfHash)).toBe(false);

    const badOriginReq = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        "x-csrf-token": rawCsrf,
      },
    });
    expect(verifyOriginHeader(badOriginReq)).toBe(false);
  });
});

describe("Stage 1 Unit: Rate Limiting with Hashed Keys & FakeClock", () => {
  it("hashes bucket keys, enforces limits, resets on new window, and cleans expired buckets", async () => {
    const clock = new FakeClock(new Date("2026-01-01T00:00:00.000Z"));
    const store = new InMemoryRateLimitStore();
    const policy = {
      scope: "client:exchange",
      windowMs: 60_000,
      maxRequests: 2,
    };

    const rawIp = "203.0.113.42";
    const r1 = await checkRateLimit(store, policy, rawIp, clock, "test-salt");
    const r2 = await checkRateLimit(store, policy, rawIp, clock, "test-salt");
    const r3 = await checkRateLimit(store, policy, rawIp, clock, "test-salt");

    expect(r1.allowed).toBe(true);
    expect(r1.count).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.count).toBe(2);
    expect(r3.allowed).toBe(false);
    expect(r3.count).toBe(3);

    // Ensure raw identifier is never stored in bucketKey
    const buckets = store.getAllBuckets();
    expect(buckets).toHaveLength(1);
    expect(buckets[0].bucketKey).not.toContain(rawIp);
    expect(buckets[0].bucketKey).toBe(
      hashRateLimitKey(`${policy.scope}:${rawIp}`, "test-salt")
    );

    // Advance past window
    clock.advanceBy(60_000);
    const r4 = await checkRateLimit(store, policy, rawIp, clock, "test-salt");
    expect(r4.allowed).toBe(true);
    expect(r4.count).toBe(1);

    const removed = await store.cleanupExpired(clock.now());
    expect(removed).toBe(1);
  });

  it("extracts client IP only from configured trusted proxy header", () => {
    const req = new Request("http://localhost:3000/api/test", {
      headers: {
        "x-forwarded-for": "198.51.100.10, 10.0.0.1",
      },
    });
    expect(extractTrustedClientIp(req)).toBe("198.51.100.10");
  });
});
