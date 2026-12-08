import type { PrismaClient } from "@prisma/client";
import { Clock, systemClock } from "./clock";
import { config } from "./config";
import { hashRateLimitKey } from "./crypto";

export interface RateLimitPolicy {
  scope: string;
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAt: Date;
}

export interface RateLimitStore {
  incrementAndCheck(
    scope: string,
    bucketKey: string,
    windowStart: Date,
    expiresAt: Date,
    maxRequests: number
  ): Promise<{ count: number }>;
  cleanupExpired(now: Date): Promise<number>;
}

export class PrismaRateLimitStore implements RateLimitStore {
  constructor(private readonly db: PrismaClient) {}

  async incrementAndCheck(
    scope: string,
    bucketKey: string,
    windowStart: Date,
    expiresAt: Date
  ): Promise<{ count: number }> {
    const id = crypto.randomUUID();
    const rows = await this.db.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimitBucket" ("id", "scope", "bucketKey", "windowStart", "count", "expiresAt")
      VALUES (${id}, ${scope}, ${bucketKey}, ${windowStart}, 1, ${expiresAt})
      ON CONFLICT ("scope", "bucketKey", "windowStart")
      DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
      RETURNING "count"
    `;
    return { count: rows[0]?.count ?? 1 };
  }

  async cleanupExpired(now: Date): Promise<number> {
    const result = await this.db.rateLimitBucket.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return result.count;
  }
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<
    string,
    { scope: string; bucketKey: string; windowStart: Date; count: number; expiresAt: Date }
  >();

  async incrementAndCheck(
    scope: string,
    bucketKey: string,
    windowStart: Date,
    expiresAt: Date
  ): Promise<{ count: number }> {
    const mapKey = `${scope}:${bucketKey}:${windowStart.toISOString()}`;
    const existing = this.buckets.get(mapKey);
    if (existing) {
      existing.count += 1;
      return { count: existing.count };
    }
    this.buckets.set(mapKey, {
      scope,
      bucketKey,
      windowStart,
      count: 1,
      expiresAt,
    });
    return { count: 1 };
  }

  async cleanupExpired(now: Date): Promise<number> {
    let removed = 0;
    for (const [k, v] of this.buckets.entries()) {
      if (v.expiresAt.getTime() <= now.getTime()) {
        this.buckets.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  getAllBuckets() {
    return Array.from(this.buckets.values());
  }
}

export function extractTrustedClientIp(request: Request): string {
  const headerName = config.trustedProxyHeader;
  const raw = request.headers.get(headerName);
  if (!raw) return "unknown";
  // First IP in comma-separated X-Forwarded-For
  const first = raw.split(",")[0]?.trim();
  return first || "unknown";
}

export function getWindowStart(now: Date, windowMs: number): Date {
  const ms = now.getTime();
  const aligned = Math.floor(ms / windowMs) * windowMs;
  return new Date(aligned);
}

export async function checkRateLimit(
  store: RateLimitStore,
  policy: RateLimitPolicy,
  rawIdentifier: string,
  clock: Clock = systemClock,
  salt: string = config.rateLimitSalt
): Promise<RateLimitResult> {
  const now = clock.now();
  const windowStart = getWindowStart(now, policy.windowMs);
  const resetAt = new Date(windowStart.getTime() + policy.windowMs);
  const bucketKey = hashRateLimitKey(`${policy.scope}:${rawIdentifier}`, salt);

  const { count } = await store.incrementAndCheck(
    policy.scope,
    bucketKey,
    windowStart,
    resetAt,
    policy.maxRequests
  );

  return {
    allowed: count <= policy.maxRequests,
    count,
    remaining: Math.max(0, policy.maxRequests - count),
    resetAt,
  };
}
