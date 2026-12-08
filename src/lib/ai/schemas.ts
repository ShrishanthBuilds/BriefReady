import { z } from "zod";

export const requirementStatusSchema = z.enum([
  "CONFIRMED",
  "UNCLEAR",
  "MISSING",
  "FREELANCER_DECISION",
]);

export const requirementProvenanceSchema = z.enum([
  "client_original",
  "client_answer",
  "freelancer_added",
  "freelancer_edited",
  "ai_generated",
]);

export const technicalLevelSchema = z.enum(["none", "basic", "technical"]);

export const projectMetadataSchema = z.object({
  suggestedTitle: z.string().max(200).nullable().optional(),
  suggestedCategory: z.string().max(100).nullable().optional(),
  refinedSummary: z.string().max(4000),
  budgetStatus: z.enum(["stated", "not_specified", "vague"]).default("not_specified"),
  budgetMin: z.number().nonnegative().nullable().optional(),
  budgetMax: z.number().nonnegative().nullable().optional(),
  budgetCurrency: z.string().max(10).nullable().optional(),
});

export const requirementItemSchema = z.object({
  stableKey: z.string().min(1).max(120),
  description: z.string().min(1).max(1000),
  category: z.string().min(1).max(100),
  explanation: z.string().min(1).max(1000),
  status: requirementStatusSchema,
  provenance: requirementProvenanceSchema,
  quote: z.string().max(1000).nullable().optional(),
  isBlocking: z.boolean().default(false),
});

export const vagueTermSchema = z.object({
  term: z.string().min(1).max(120),
  quote: z.string().min(1).max(1000),
  explanation: z.string().min(1).max(1000),
  requirementStableKey: z.string().max(120).nullable().optional(),
});

export const rawClarificationQuestionSchema = z.object({
  requirementStableKey: z.string().max(120).nullable().optional(),
  text: z.string().min(1).max(1000),
  priority: z.number().int().min(1).max(100).default(50),
  technicalLevel: z.unknown().optional(),
  essential: z.boolean().default(false),
  questionType: z.enum(["standard", "budget", "contradiction"]).default("standard"),
});

export const deliverableSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().min(1).max(1000),
});

export const generatedBriefSchema = z.object({
  overview: z.string(),
  objectives: z.string(),
  scope: z.string(),
  confirmedFeatures: z.string(),
  pagesScreens: z.string(),
  functionalRequirements: z.string(),
  nonFunctionalRequirements: z.string(),
  designRequirements: z.string(),
  technologyPreferences: z.string(),
  budget: z.string(),
  contentResponsibilities: z.string(),
  deliverables: z.string(),
  timelineAndMilestones: z.string(),
  clientResponsibilities: z.string(),
  freelancerResponsibilities: z.string(),
  acceptanceCriteria: z.string(),
  risksAccepted: z.string(),
  outOfScope: z.string(),
  outstandingQuestions: z.string(),
});

export const aiAnalysisOutputSchema = z.object({
  metadata: projectMetadataSchema,
  confirmedRequirements: z.array(requirementItemSchema).default([]),
  unclearRequirements: z.array(requirementItemSchema).default([]),
  missingRequirements: z.array(requirementItemSchema).default([]),
  deliverables: z.array(deliverableSchema).default([]),
  features: z.array(requirementItemSchema).default([]),
  constraints: z.array(requirementItemSchema).default([]),
  deadlines: z.array(requirementItemSchema).default([]),
  clientResponsibilities: z.array(requirementItemSchema).default([]),
  freelancerResponsibilities: z.array(requirementItemSchema).default([]),
  vagueTerms: z.array(vagueTermSchema).default([]),
  clarificationQuestions: z.array(rawClarificationQuestionSchema).default([]),
});

export type AIAnalysisOutput = z.infer<typeof aiAnalysisOutputSchema>;
export type RequirementItemInput = z.infer<typeof requirementItemSchema>;

export function sanitizeTechnicalLevel(raw: unknown): "none" | "basic" | "technical" {
  if (raw === "none" || raw === "basic" || raw === "technical") {
    return raw;
  }
  // Spec: A missing or invalid value becomes "technical" (hidden from 0-7 and prefer_not_to_say)
  return "technical";
}
