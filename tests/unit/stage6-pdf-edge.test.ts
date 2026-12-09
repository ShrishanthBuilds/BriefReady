import { describe, expect, it, vi, afterEach } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generateBriefPdf } from "@/lib/pdf";
import { AIAnalysisError, runAIAnalysis } from "@/lib/ai/provider";
import type { BriefSections } from "@/lib/brief-types";

describe("Stage 6 Unit: Unicode Multi-Page PDF & Edge Cases", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_API_KEY;
  });

  it("generates a multi-page PDF with embedded Unicode font (accented Latin + Cyrillic)", async () => {
    const longParagraph = Array.from(
      { length: 45 },
      (_, i) =>
        `Requirement ${i + 1}: Support Café, naïve, résumé, Zürich (accented Latin) and Привет мир / Интернет-магазин (Cyrillic) without mojibake.`
    ).join("\n");

    const sections: BriefSections = {
      overview: "Café & Boutique Zürich — Интернет-магазин",
      objectives: longParagraph,
      scope: longParagraph,
      confirmedFeatures: "Product catalog (To be confirmed)",
      pagesScreens: "To be confirmed.",
      functionalRequirements: longParagraph,
      nonFunctionalRequirements: "",
      designRequirements: "To be confirmed.",
      technologyPreferences: "",
      budget: "USD 2500",
      contentResponsibilities: "To be confirmed.",
      deliverables: "Confirmed Brief PDF",
      timelineAndMilestones: "To be confirmed.",
      clientResponsibilities: "To be confirmed.",
      freelancerResponsibilities: "Implementation",
      acceptanceCriteria: "All confirmed requirements delivered.",
      risksAccepted: "None.",
      outOfScope: "None.",
      outstandingQuestions: "None.",
    };

    const pdfBytes = await generateBriefPdf({
      projectTitle: "Café Zürich — Интернет-магазин",
      projectStatus: "BRIEF_READY",
      versionNumber: 1,
      createdAt: new Date("2026-07-10T10:00:00.000Z"),
      confirmedAt: new Date("2026-07-10T11:00:00.000Z"),
      sections,
      deliverables: [
        {
          name: "Confirmed Brief",
          description: "Finalized scope for Café Zürich",
          status: "completed",
          isCompleted: true,
        },
      ],
      decisions: [],
    });

    expect(pdfBytes.byteLength).toBeGreaterThan(5000);
    const header = Buffer.from(pdfBytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");

    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("retries invalid AI JSON a bounded number of times and fails with schema_error", async () => {
    process.env.AI_API_KEY = "sk-test-fake";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "not valid json {" } }],
          }),
          { status: 200 }
        )
      )
    );

    await expect(
      runAIAnalysis({
        originalRequest: "Build a modern e-commerce website quickly.",
        maxRetries: 2,
      })
    ).rejects.toThrow(AIAnalysisError);

    // 1 initial attempt + 2 retries = 3 calls
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
