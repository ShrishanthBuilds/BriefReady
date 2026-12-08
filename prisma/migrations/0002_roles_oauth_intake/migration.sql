-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('FREELANCER', 'CLIENT');

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'FREELANCER';
ALTER TABLE "User" ADD COLUMN "googleId" TEXT;
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

-- AlterTable Project
ALTER TABLE "Project" ADD COLUMN "clientId" TEXT;
ALTER TABLE "Project" ADD COLUMN "clientMobileShared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Project" ADD COLUMN "clientMobileNumber" TEXT;
CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
