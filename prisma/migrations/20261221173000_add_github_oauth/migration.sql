-- AlterTable
ALTER TABLE "Developer" ADD COLUMN     "githubAccessToken" TEXT,
ADD COLUMN     "githubId" TEXT,
ADD COLUMN     "githubLinkedAt" TIMESTAMP(3),
ADD COLUMN     "githubRefreshToken" TEXT,
ADD COLUMN     "githubTokenExpiresAt" TIMESTAMP(3),
ADD COLUMN     "githubUsername" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Developer_githubId_key" ON "Developer"("githubId");
