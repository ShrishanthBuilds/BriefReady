import type { z } from "zod";
import type { generatedBriefSchema } from "./ai/schemas";

export type BriefSections = z.infer<typeof generatedBriefSchema>;

export const BRIEF_SECTION_LABELS: Array<{
  key: keyof BriefSections;
  label: string;
}> = [
  { key: "overview", label: "Overview" },
  { key: "objectives", label: "Objectives" },
  { key: "scope", label: "Scope" },
  { key: "confirmedFeatures", label: "Confirmed Features" },
  { key: "pagesScreens", label: "Pages / Screens" },
  { key: "functionalRequirements", label: "Functional Requirements" },
  { key: "nonFunctionalRequirements", label: "Non-Functional Requirements" },
  { key: "designRequirements", label: "Design Requirements" },
  { key: "technologyPreferences", label: "Technology Preferences" },
  { key: "budget", label: "Budget" },
  { key: "contentResponsibilities", label: "Content Responsibilities" },
  { key: "deliverables", label: "Deliverables" },
  { key: "timelineAndMilestones", label: "Timeline and Milestones" },
  { key: "clientResponsibilities", label: "Client Responsibilities" },
  { key: "freelancerResponsibilities", label: "Freelancer Responsibilities" },
  { key: "acceptanceCriteria", label: "Acceptance Criteria" },
  { key: "risksAccepted", label: "Risks Accepted" },
  { key: "outOfScope", label: "Out of Scope" },
  { key: "outstandingQuestions", label: "Outstanding Questions" },
];
