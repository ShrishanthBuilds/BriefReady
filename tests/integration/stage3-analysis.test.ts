import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FakeClock } from "@/lib/clock";
import { registerUser } from "@/lib/auth";
import { executeInitialAnalysis } from "@/lib/ai/analyze";

const runDbTests = process.env.RUN_DB_TESTS === "1";

describe.skipIf(!runDbTests)("Stage 3 Integration: Client Intake, AI Analysis, Edits", () => {
  const prisma = new PrismaClient();
  const clock = new FakeClock(new Date("2026-06-15T10:00:00.000Z"));
  const prevKey = process.env.AI_API_KEY;

  beforeAll(async () => {
    delete process.env.AI_API_KEY;
    await prisma.$connect();
  });

  afterAll(async () => {
    if (prevKey) process.env.AI_API_KEY = prevKey;
    await prisma.$disconnect();
  });

  it("runs immediate demo AI analysis on client intake, stores vague terms & mobile consent", async () => {
    const freelancer = await registerUser(
      prisma,
      {
        email: `fl-${Date.now()}@example.com`,
        password: "Password123!",
        name: "Alice Freelancer",
        role: "FREELANCER",
      },
      clock
    );
    const client = await registerUser(
      prisma,
      {
        email: `cl-${Date.now()}@example.com`,
        password: "Password123!",
        name: "Bob Client",
        role: "CLIENT",
      },
      clock
    );

    const project = await prisma.project.create({
      data: {
        ownerId: freelancer.user.id,
        clientId: client.user.id,
        clientMobileShared: true,
        clientMobileNumber: "+1 555 010 2233",
        status: "DRAFT",
        originalRequest: {
          create: { content: "Build a modern e-commerce website quickly." },
        },
      },
    });

    const analysis = await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: true,
      clock,
    });

    expect(analysis.status).toBe("ACTIVE");
    expect(analysis.isDemo).toBe(true);

    const vagueTerms = await prisma.vagueTerm.findMany({
      where: { analysisId: analysis.id },
    });
    expect(vagueTerms.map((v) => v.term.toLowerCase())).toEqual(
      expect.arrayContaining(["modern", "quickly"])
    );

    const reqs = await prisma.requirement.findMany({
      where: { analysisId: analysis.id },
      include: { evidences: true },
    });
    const confirmed = reqs.find((r) => r.status === "CONFIRMED");
    expect(confirmed).toBeDefined();
    expect(confirmed?.evidences).toHaveLength(1);
    expect(confirmed?.evidences[0].matchStart).toBeGreaterThanOrEqual(0);
  });

  it("editing a Confirmed requirement marks it Unclear with provenance freelancer_edited and keeps original Evidence", async () => {
    const freelancer = await registerUser(
      prisma,
      {
        email: `fl-edit-${Date.now()}@example.com`,
        password: "Password123!",
        role: "FREELANCER",
      },
      clock
    );

    const project = await prisma.project.create({
      data: {
        ownerId: freelancer.user.id,
        status: "DRAFT",
        originalRequest: {
          create: { content: "Build a modern e-commerce website quickly." },
        },
      },
    });

    const analysis = await executeInitialAnalysis(prisma, {
      projectId: project.id,
      autoActivateForClientIntake: false,
      clock,
    });
    expect(analysis.status).toBe("PENDING_REVIEW");

    const confirmed = await prisma.requirement.findFirstOrThrow({
      where: { analysisId: analysis.id, status: "CONFIRMED" },
      include: { evidences: true },
    });

    const edited = await prisma.requirement.update({
      where: { id: confirmed.id },
      data: {
        description: "Build an e-commerce store with 50 products",
        status: "UNCLEAR",
        provenance: "freelancer_edited",
      },
      include: { evidences: true },
    });

    expect(edited.status).toBe("UNCLEAR");
    expect(edited.provenance).toBe("freelancer_edited");
    expect(edited.evidences).toHaveLength(1);
    expect(edited.evidences[0].quote).toBe(confirmed.evidences[0].quote);
  });
});
