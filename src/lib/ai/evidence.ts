import type {
  RequirementProvenance,
  RequirementStatus,
} from "@prisma/client";

export interface EvidenceSource {
  sourceType: "original_request" | "client_answer";
  sourceId: string;
  text: string;
}

export interface QuoteMatchResult {
  matched: boolean;
  sourceType?: "original_request" | "client_answer";
  sourceId?: string;
  normalizedQuote?: string;
  matchStart?: number;
  matchEnd?: number;
}

export function normalizeQuoteText(input: string): string {
  return input
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function verifyQuoteInSources(
  quote: string | null | undefined,
  sources: EvidenceSource[]
): QuoteMatchResult {
  if (!quote) return { matched: false };
  const normalizedQuote = normalizeQuoteText(quote);
  if (!normalizedQuote) return { matched: false };
  const needle = normalizedQuote.toLowerCase();

  for (const src of sources) {
    const normalizedSource = normalizeQuoteText(src.text);
    const haystack = normalizedSource.toLowerCase();
    const idx = haystack.indexOf(needle);
    if (idx !== -1) {
      return {
        matched: true,
        sourceType: src.sourceType,
        sourceId: src.sourceId,
        normalizedQuote,
        matchStart: idx,
        matchEnd: idx + needle.length,
      };
    }
  }

  return { matched: false };
}

const URGENCY_ONLY_WORDS = /\b(quickly|asap|urgent|urgently|soon|fast|rush)\b/i;
const DATE_OR_DURATION_PATTERN =
  /\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(\/\d{2,4})?|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d+\s+(day|days|week|weeks|month|months))\b/i;

/**
 * Second, separate validation pass:
 * Checks that a CONFIRMED requirement's quote directly states the requirement
 * rather than being an inference (e.g. "e-commerce website" does NOT confirm payments).
 */
export function validateConfirmedSupport(params: {
  description: string;
  category: string;
  quote: string;
}): { valid: boolean; reason?: string } {
  const desc = normalizeQuoteText(params.description).toLowerCase();
  const q = normalizeQuoteText(params.quote).toLowerCase();

  if (!q) {
    return { valid: false, reason: "Missing supporting quote for Confirmed requirement." };
  }

  // Rule: "e-commerce website" alone never confirms payment processing, product counts, shipping, or accounts
  const inferredEcommerceConcepts = [
    { descTerm: /\b(payment|stripe|paypal|checkout|credit card)\b/, quoteTerms: /\b(payment|payments|stripe|paypal|checkout|credit card|card)\b/ },
    { descTerm: /\b(product count|number of products|\d+\s+products)\b/, quoteTerms: /\b(\d+\s+products|catalog size|product count)\b/ },
    { descTerm: /\b(shipping|delivery)\b/, quoteTerms: /\b(shipping|delivery)\b/ },
    { descTerm: /\b(user account|login|authentication|sign up)\b/, quoteTerms: /\b(account|accounts|login|auth|authentication|sign up|register)\b/ },
  ];

  for (const rule of inferredEcommerceConcepts) {
    if (rule.descTerm.test(desc) && !rule.quoteTerms.test(q)) {
      return {
        valid: false,
        reason: `Quote "${params.quote}" does not explicitly state "${params.description}".`,
      };
    }
  }

  // Rule: urgency words ("quickly", "ASAP", "urgent") never confirm a deadline
  if (
    (params.category.toLowerCase().includes("deadline") ||
      /\b(deadline|due date|launch date|delivery date)\b/i.test(desc)) &&
    URGENCY_ONLY_WORDS.test(q) &&
    !DATE_OR_DURATION_PATTERN.test(q)
  ) {
    return {
      valid: false,
      reason: `Urgency wording ("${params.quote}") cannot confirm a concrete deadline.`,
    };
  }

  return { valid: true };
}

export function isValidStatusProvenance(params: {
  status: RequirementStatus;
  provenance: RequirementProvenance;
  hasVerifiedQuote: boolean;
  isYouDecideAnswer?: boolean;
}): boolean {
  const { status, provenance, hasVerifiedQuote, isYouDecideAnswer } = params;

  // freelancer_added and freelancer_edited may NEVER be Confirmed
  if (
    (provenance === "freelancer_added" || provenance === "freelancer_edited") &&
    status === "CONFIRMED"
  ) {
    return false;
  }

  // FREELANCER_DECISION with client_original / client_answer requires verified delegation quote or you_decide answer
  if (
    status === "FREELANCER_DECISION" &&
    (provenance === "client_original" || provenance === "client_answer")
  ) {
    return hasVerifiedQuote || Boolean(isYouDecideAnswer);
  }

  // CONFIRMED requires verified quote
  if (status === "CONFIRMED") {
    return hasVerifiedQuote;
  }

  return true;
}
