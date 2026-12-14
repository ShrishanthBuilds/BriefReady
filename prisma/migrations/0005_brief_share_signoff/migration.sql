ALTER TABLE "BriefConfirmation"
  ADD COLUMN "shareTokenHash" TEXT,
  ADD COLUMN "clientSignedOffAt" TIMESTAMP(3),
  ADD COLUMN "clientSignOffName" TEXT,
  ADD COLUMN "clientSignOffNote" TEXT;

CREATE UNIQUE INDEX "BriefConfirmation_shareTokenHash_key" ON "BriefConfirmation"("shareTokenHash");
