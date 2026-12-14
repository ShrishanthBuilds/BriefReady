import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { detectContradictions } from "@/lib/reanalysis";
import { hashPassword, hashToken, generateToken } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/email";

const runDb = process.env.RUN_DB_TESTS === "1";

describe("Round 3 Unit: Contradictions & Transactional Email", () => {
  it("detects timeline, CMS, localization, and design-asset contradictions", () => {
    const found = detectContradictions(
      "We want a static site in English only with a flexible timeline and we already have Figma designs ready.",
      [
        {
          id: "a1",
          questionText: "Any updates?",
          text: "Actually we need an admin dashboard, multi-language support, a hard deadline within 2 weeks, and full branding design from scratch.",
        },
      ]
    );
    const keys = found.map((c) => c.stableKey);
    expect(keys).toContain("timeline-deadline");
    expect(keys).toContain("cms-admin");
    expect(keys).toContain("localization");
    expect(keys).toContain("design-assets");
  });

  it("delivers email via dev console fallback in non-production", async () => {
    const res = await sendTransactionalEmail({
      to: "client@example.com",
      subject: "Test",
      text: "Hello",
    });
    expect(res.sent).toBe(true);
    expect(res.provider).toBe("dev_console");
  });
});

describe.skipIf(!runDb)("Round 3 Integration: Brief Share Sign-Off", () => {
  const prisma = new PrismaClient();

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("stores shareTokenHash on active BriefConfirmation and records client sign-off", async () => {
    const email = `r3_${Date.now()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        name: "R3 Tester",
        passwordHash: hashPassword("Pass123!"),
      },
    });

    const project = await prisma.project.create({
      data: {
        ownerId: user.id,
        title: "R3 Signoff Project",
        status: "BRIEF_READY",
      },
    });

    const brief = await prisma.brief.create({
      data: {
        projectId: project.id,
        draftSectionsJson: { overview: "Confirmed overview" },
      },
    });

    const version = await prisma.briefVersion.create({
      data: {
        briefId: brief.id,
        projectId: project.id,
        versionNumber: 1,
        snapshotJson: { overview: "Confirmed overview" },
        contentHash: "hash-v1",
      },
    });

    const rawToken = generateToken(32);
    const confirmation = await prisma.briefConfirmation.create({
      data: {
        projectId: project.id,
        briefVersionId: version.id,
        confirmedByUserId: user.id,
        decisionsSnapshot: [],
        status: "active",
        shareTokenHash: hashToken(rawToken),
      },
    });

    const found = await prisma.briefConfirmation.findFirst({
      where: { shareTokenHash: hashToken(rawToken), status: "active" },
    });
    expect(found?.id).toBe(confirmation.id);

    const signed = await prisma.briefConfirmation.update({
      where: { id: confirmation.id },
      data: {
        clientSignedOffAt: new Date(),
        clientSignOffName: "Alice Client",
        clientSignOffNote: "Approved!",
      },
    });
    expect(signed.clientSignOffName).toBe("Alice Client");
    expect(signed.clientSignedOffAt).not.toBeNull();

    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: user.id } });
  });
});
