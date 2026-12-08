-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'AWAITING_CLIENT_CLARIFICATION', 'ANSWERS_RECEIVED', 'BRIEF_READY');
CREATE TYPE "RatingChoice" AS ENUM ('numeric', 'prefer_not_to_say');
CREATE TYPE "RatingSource" AS ENUM ('client_link', 'entered_by_freelancer_for_client');
CREATE TYPE "BudgetStatus" AS ENUM ('stated', 'not_specified', 'vague');
CREATE TYPE "AnalysisStatus" AS ENUM ('RUNNING', 'PENDING_REVIEW', 'ACTIVE', 'STALE', 'SUPERSEDED', 'REJECTED', 'FAILED');
CREATE TYPE "RequirementStatus" AS ENUM ('CONFIRMED', 'UNCLEAR', 'MISSING', 'FREELANCER_DECISION');
CREATE TYPE "RequirementProvenance" AS ENUM ('client_original', 'client_answer', 'freelancer_added', 'freelancer_edited', 'ai_generated');
CREATE TYPE "EvidenceSourceType" AS ENUM ('original_request', 'client_answer');
CREATE TYPE "TechnicalLevel" AS ENUM ('none', 'basic', 'technical');
CREATE TYPE "QuestionType" AS ENUM ('standard', 'budget', 'contradiction');
CREATE TYPE "AnswerType" AS ENUM ('text', 'not_sure', 'you_decide');
CREATE TYPE "AnswerSource" AS ENUM ('client_link', 'entered_by_freelancer');
CREATE TYPE "ClientLinkState" AS ENUM ('OPEN', 'LOCKED_ANALYSIS', 'HELD_FOR_REVIEW', 'CLOSED');
CREATE TYPE "DecisionType" AS ENUM ('accept', 'defer', 'exclude');
CREATE TYPE "DecisionRecordStatus" AS ENUM ('active', 'superseded');
CREATE TYPE "ResolutionStatus" AS ENUM ('open', 'resolved');
CREATE TYPE "BriefConfirmationStatus" AS ENUM ('active', 'superseded');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "csrfTokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT,
    "category" TEXT,
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "ratingChoice" "RatingChoice",
    "clientTechLevel" INTEGER,
    "ratingSource" "RatingSource",
    "ratingUpdatedAt" TIMESTAMP(3),
    "budgetMin" DECIMAL(14,2),
    "budgetMax" DECIMAL(14,2),
    "budgetCurrency" TEXT,
    "budgetStatus" "BudgetStatus" NOT NULL DEFAULT 'not_specified',
    "budgetSourceAnswerId" TEXT,
    "publicSummaryDraft" TEXT,
    "publicSummaryApproved" TEXT,
    "publicSummaryApprovedAt" TIMESTAMP(3),
    "lockOwnerId" TEXT,
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "lockExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OriginalRequest" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OriginalRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Analysis" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'RUNNING',
    "lockVersion" INTEGER NOT NULL,
    "failureCategory" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "provider" TEXT,
    "model" TEXT,
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "summaryJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    CONSTRAINT "Analysis_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnalysisAnswer" (
    "analysisId" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    CONSTRAINT "AnalysisAnswer_pkey" PRIMARY KEY ("analysisId","answerId")
);

CREATE TABLE "Requirement" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "analysisId" TEXT,
    "stableKey" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "status" "RequirementStatus" NOT NULL,
    "provenance" "RequirementProvenance" NOT NULL,
    "isBlocking" BOOLEAN NOT NULL DEFAULT false,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "noLongerDetected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Requirement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "sourceType" "EvidenceSourceType" NOT NULL,
    "originalRequestId" TEXT,
    "answerId" TEXT,
    "quote" TEXT NOT NULL,
    "normalizedQuote" TEXT NOT NULL,
    "matchStart" INTEGER NOT NULL,
    "matchEnd" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EvidenceWithdrawal" (
    "id" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvidenceWithdrawal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VagueTerm" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "requirementStableKey" TEXT,
    "term" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "matchStart" INTEGER NOT NULL,
    "matchEnd" INTEGER NOT NULL,
    "explanation" TEXT NOT NULL,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedManually" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VagueTerm_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClarificationQuestion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "analysisId" TEXT,
    "requirementStableKey" TEXT,
    "text" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 50,
    "technicalLevel" "TechnicalLevel" NOT NULL DEFAULT 'none',
    "essential" BOOLEAN NOT NULL DEFAULT false,
    "isCustomFreelancer" BOOLEAN NOT NULL DEFAULT false,
    "isSkipped" BOOLEAN NOT NULL DEFAULT false,
    "questionType" "QuestionType" NOT NULL DEFAULT 'standard',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClarificationQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Answer" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "answerType" "AnswerType" NOT NULL,
    "answerSource" "AnswerSource" NOT NULL,
    "text" TEXT,
    "budgetMin" DECIMAL(14,2),
    "budgetMax" DECIMAL(14,2),
    "budgetCurrency" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Answer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientLink" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "state" "ClientLinkState" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "heldAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClientLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientSession" (
    "id" TEXT NOT NULL,
    "clientLinkId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "csrfTokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClientSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientSubmission" (
    "id" TEXT NOT NULL,
    "clientLinkId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "resultJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClientSubmission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "submissionId" TEXT,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Brief" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "draftSectionsJson" JSONB NOT NULL,
    "draftVersionNumber" INTEGER NOT NULL DEFAULT 1,
    "isDirty" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Brief_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BriefVersion" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "snapshotJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BriefVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Deliverable" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Deliverable_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ItemDecision" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "requirementStableKey" TEXT NOT NULL,
    "decision" "DecisionType" NOT NULL,
    "reason" TEXT,
    "acknowledgedBlocking" BOOLEAN NOT NULL DEFAULT false,
    "resolutionStatus" "ResolutionStatus",
    "resolutionNote" TEXT,
    "status" "DecisionRecordStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),
    CONSTRAINT "ItemDecision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BriefConfirmation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "briefVersionId" TEXT NOT NULL,
    "confirmedByUserId" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisionsSnapshot" JSONB NOT NULL,
    "status" "BriefConfirmationStatus" NOT NULL DEFAULT 'active',
    CONSTRAINT "BriefConfirmation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RatingHistory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "ratingChoice" "RatingChoice" NOT NULL,
    "clientTechLevel" INTEGER,
    "ratingSource" "RatingSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RatingHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RateLimitBucket" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "bucketKey" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "UserSession_tokenHash_key" ON "UserSession"("tokenHash");
CREATE INDEX "UserSession_userId_idx" ON "UserSession"("userId");
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");
CREATE INDEX "Project_ownerId_idx" ON "Project"("ownerId");
CREATE INDEX "Project_status_idx" ON "Project"("status");
CREATE UNIQUE INDEX "OriginalRequest_projectId_key" ON "OriginalRequest"("projectId");
CREATE UNIQUE INDEX "Analysis_projectId_version_key" ON "Analysis"("projectId", "version");
CREATE INDEX "Analysis_projectId_status_idx" ON "Analysis"("projectId", "status");
CREATE INDEX "Requirement_projectId_stableKey_idx" ON "Requirement"("projectId", "stableKey");
CREATE INDEX "Requirement_analysisId_idx" ON "Requirement"("analysisId");
CREATE INDEX "Evidence_requirementId_idx" ON "Evidence"("requirementId");
CREATE INDEX "Evidence_answerId_idx" ON "Evidence"("answerId");
CREATE UNIQUE INDEX "EvidenceWithdrawal_evidenceId_key" ON "EvidenceWithdrawal"("evidenceId");
CREATE INDEX "VagueTerm_analysisId_idx" ON "VagueTerm"("analysisId");
CREATE INDEX "ClarificationQuestion_projectId_idx" ON "ClarificationQuestion"("projectId");
CREATE INDEX "ClarificationQuestion_analysisId_idx" ON "ClarificationQuestion"("analysisId");
CREATE UNIQUE INDEX "Answer_questionId_version_key" ON "Answer"("questionId", "version");
CREATE INDEX "Answer_projectId_idx" ON "Answer"("projectId");
-- Partial unique index: one current, non-withdrawn answer per question
CREATE UNIQUE INDEX "Answer_questionId_isCurrent_key" ON "Answer"("questionId") WHERE "isCurrent" = true AND "withdrawnAt" IS NULL;
CREATE UNIQUE INDEX "ClientLink_tokenHash_key" ON "ClientLink"("tokenHash");
CREATE INDEX "ClientLink_projectId_state_idx" ON "ClientLink"("projectId", "state");
CREATE UNIQUE INDEX "ClientSession_tokenHash_key" ON "ClientSession"("tokenHash");
CREATE INDEX "ClientSession_clientLinkId_idx" ON "ClientSession"("clientLinkId");
CREATE UNIQUE INDEX "ClientSubmission_clientLinkId_submissionId_key" ON "ClientSubmission"("clientLinkId", "submissionId");
CREATE UNIQUE INDEX "Notification_recipientUserId_submissionId_key" ON "Notification"("recipientUserId", "submissionId");
CREATE INDEX "Notification_recipientUserId_isRead_idx" ON "Notification"("recipientUserId", "isRead");
CREATE UNIQUE INDEX "Brief_projectId_key" ON "Brief"("projectId");
CREATE UNIQUE INDEX "BriefVersion_briefId_versionNumber_key" ON "BriefVersion"("briefId", "versionNumber");
CREATE INDEX "BriefVersion_projectId_idx" ON "BriefVersion"("projectId");
CREATE INDEX "Deliverable_projectId_idx" ON "Deliverable"("projectId");
CREATE INDEX "ItemDecision_projectId_requirementStableKey_status_idx" ON "ItemDecision"("projectId", "requirementStableKey", "status");
CREATE INDEX "BriefConfirmation_projectId_status_idx" ON "BriefConfirmation"("projectId", "status");
CREATE INDEX "RatingHistory_projectId_createdAt_idx" ON "RatingHistory"("projectId", "createdAt");
CREATE UNIQUE INDEX "RateLimitBucket_scope_bucketKey_windowStart_key" ON "RateLimitBucket"("scope", "bucketKey", "windowStart");
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

-- AddForeignKey
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OriginalRequest" ADD CONSTRAINT "OriginalRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Analysis" ADD CONSTRAINT "Analysis_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AnalysisAnswer" ADD CONSTRAINT "AnalysisAnswer_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AnalysisAnswer" ADD CONSTRAINT "AnalysisAnswer_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "Answer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "Requirement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_originalRequestId_fkey" FOREIGN KEY ("originalRequestId") REFERENCES "OriginalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "Answer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceWithdrawal" ADD CONSTRAINT "EvidenceWithdrawal_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceWithdrawal" ADD CONSTRAINT "EvidenceWithdrawal_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "Answer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VagueTerm" ADD CONSTRAINT "VagueTerm_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClarificationQuestion" ADD CONSTRAINT "ClarificationQuestion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClarificationQuestion" ADD CONSTRAINT "ClarificationQuestion_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Answer" ADD CONSTRAINT "Answer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ClarificationQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Answer" ADD CONSTRAINT "Answer_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientLink" ADD CONSTRAINT "ClientLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientSession" ADD CONSTRAINT "ClientSession_clientLinkId_fkey" FOREIGN KEY ("clientLinkId") REFERENCES "ClientLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientSubmission" ADD CONSTRAINT "ClientSubmission_clientLinkId_fkey" FOREIGN KEY ("clientLinkId") REFERENCES "ClientLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BriefVersion" ADD CONSTRAINT "BriefVersion_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BriefVersion" ADD CONSTRAINT "BriefVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ItemDecision" ADD CONSTRAINT "ItemDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BriefConfirmation" ADD CONSTRAINT "BriefConfirmation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BriefConfirmation" ADD CONSTRAINT "BriefConfirmation_briefVersionId_fkey" FOREIGN KEY ("briefVersionId") REFERENCES "BriefVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BriefConfirmation" ADD CONSTRAINT "BriefConfirmation_confirmedByUserId_fkey" FOREIGN KEY ("confirmedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RatingHistory" ADD CONSTRAINT "RatingHistory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
