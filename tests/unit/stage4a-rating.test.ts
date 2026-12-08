import { describe, expect, it } from "vitest";
import {
  isTechnicalLevelAllowed,
  parseBudgetText,
  ratingInputSchema,
} from "@/lib/questions";

describe("Stage 4a Unit: Rating Validation & Question Filtering", () => {
  it("rejects invalid rating values (-1, 11, 4.5, 'abc')", () => {
    for (const bad of [-1, 11, 4.5, "abc", null, undefined]) {
      const res = ratingInputSchema.safeParse({
        ratingChoice: "numeric",
        clientTechLevel: bad,
      });
      expect(res.success).toBe(false);
    }

    expect(
      ratingInputSchema.safeParse({
        ratingChoice: "numeric",
        clientTechLevel: 0,
      }).success
    ).toBe(true);

    expect(
      ratingInputSchema.safeParse({
        ratingChoice: "numeric",
        clientTechLevel: 10,
      }).success
    ).toBe(true);

    expect(
      ratingInputSchema.safeParse({
        ratingChoice: "prefer_not_to_say",
      }).success
    ).toBe(true);
  });

  it("enforces technicalLevel policy for ratings 0, 2, 3, 4, 7, 8, null, and prefer_not_to_say", () => {
    // Unanswered rating gate blocks everything
    expect(isTechnicalLevelAllowed("none", null, null)).toBe(false);
    expect(isTechnicalLevelAllowed("basic", null, null)).toBe(false);
    expect(isTechnicalLevelAllowed("technical", null, null)).toBe(false);

    // 0, 2, 3 and prefer_not_to_say allow ONLY "none"
    for (const level of [0, 2, 3]) {
      expect(isTechnicalLevelAllowed("none", "numeric", level)).toBe(true);
      expect(isTechnicalLevelAllowed("basic", "numeric", level)).toBe(false);
      expect(isTechnicalLevelAllowed("technical", "numeric", level)).toBe(false);
    }
    expect(isTechnicalLevelAllowed("none", "prefer_not_to_say", null)).toBe(true);
    expect(isTechnicalLevelAllowed("basic", "prefer_not_to_say", null)).toBe(false);
    expect(isTechnicalLevelAllowed("technical", "prefer_not_to_say", null)).toBe(false);

    // 4 and 7 allow "none" and "basic", never "technical"
    for (const level of [4, 7]) {
      expect(isTechnicalLevelAllowed("none", "numeric", level)).toBe(true);
      expect(isTechnicalLevelAllowed("basic", "numeric", level)).toBe(true);
      expect(isTechnicalLevelAllowed("technical", "numeric", level)).toBe(false);
    }

    // 8+ allows all three
    expect(isTechnicalLevelAllowed("none", "numeric", 8)).toBe(true);
    expect(isTechnicalLevelAllowed("basic", "numeric", 8)).toBe(true);
    expect(isTechnicalLevelAllowed("technical", "numeric", 8)).toBe(true);
  });

  it("parses numeric/range budgets as stated and 'reasonable'/'affordable' as vague", () => {
    expect(parseBudgetText("2500")).toEqual({
      budgetStatus: "stated",
      budgetMin: 2500,
      budgetMax: 2500,
    });
    expect(parseBudgetText("1,500 - 3,000")).toEqual({
      budgetStatus: "stated",
      budgetMin: 1500,
      budgetMax: 3000,
    });
    expect(parseBudgetText("reasonable")).toEqual({
      budgetStatus: "vague",
      budgetMin: null,
      budgetMax: null,
    });
    expect(parseBudgetText("affordable")).toEqual({
      budgetStatus: "vague",
      budgetMin: null,
      budgetMax: null,
    });
  });
});
