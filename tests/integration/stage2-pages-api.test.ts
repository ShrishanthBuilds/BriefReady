import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { config } from "@/lib/config";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 2 Integration: Projects & Dashboard Data", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-06-10T12:00:00.000Z"));

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a project with OriginalRequest and isolates project queries by ownerId", async () => {
    const ownerA = await registerUser(
      prisma,
      { email: `s2a-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );
    const ownerB = await registerUser(
      prisma,
      { email: `s2b-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );

    const reqText = "Build a modern e-commerce website quickly.";
    const created = await prisma.project.create({
      data: {
        ownerId: ownerA.user.id,
        title: "E-Commerce",
        category: "Web",
        status: "DRAFT",
        originalRequest: {
          create: { content: reqText },
        },
      },
      include: { originalRequest: true },
    });

    expect(created.originalRequest?.content).toBe(reqText);
    expect(created.originalRequest?.content.length).toBeLessThanOrEqual(
      config.maxRequestLength
    );

    const bProjects = await prisma.project.findMany({
      where: { ownerId: ownerB.user.id },
    });
    expect(bProjects.some((p) => p.id === created.id)).toBe(false);
  });

  it("computes real status counts and hold reminders without fake stats", async () => {
    const user = await registerUser(
      prisma,
      { email: `s2counts-${Date.now()}@example.com`, password: "Password123!" },
      clock
    );

    const threeDaysAgo = new Date(clock.now().getTime() - 3 * 24 * 60 * 60 * 1000);

    await prisma.project.create({
      data: { ownerId: user.user.id, title: "Draft 1", status: "DRAFT" },
    });
    await prisma.project.create({
      data: {
        ownerId: user.user.id,
        title: "Held Link",
        status: "AWAITING_CLIENT_CLARIFICATION",
        clientLinks: {
          create: {
            tokenHash: `hash-${Date.now()}`,
            state: "HELD_FOR_REVIEW",
            heldAt: threeDaysAgo,
            expiresAt: new Date(clock.now().getTime() + 7 * 24 * 60 * 60 * 1000),
          },
        },
      },
    });
    await prisma.project.create({
      data: { ownerId: user.user.id, title: "Ready 1", status: "BRIEF_READY" },
    });

    const projects = await prisma.project.findMany({
      where: { ownerId: user.user.id },
      include: {
        clientLinks: {
          where: { state: "HELD_FOR_REVIEW", revokedAt: null },
        },
      },
    });

    const holdCutoff = new Date(
      clock.now().getTime() - config.holdReminderDays * 24 * 60 * 60 * 1000
    );
    const heldCount = projects.filter((p) =>
      p.clientLinks.some((l) => l.heldAt && l.heldAt <= holdCutoff)
    ).length;

    expect(projects).toHaveLength(3);
    expect(projects.filter((p) => p.status === "DRAFT")).toHaveLength(1);
    expect(projects.filter((p) => p.status === "BRIEF_READY")).toHaveLength(1);
    expect(heldCount).toBe(1);
  });
});
