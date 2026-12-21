-- AlterTable
ALTER TABLE "Developer" ADD COLUMN     "githubAccessToken" TEXT,
ADD COLUMN     "githubId" TEXT,
ADD COLUMN     "githubLinkedAt" TIMESTAMP(3),
ADD COLUMN     "githubRefreshToken" TEXT,
ADD COLUMN     "githubTokenExpiresAt" TIMESTAMP(3),
ADD COLUMN     "githubUsername" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Developer_githubId_key" ON "Developer"("githubId");

-- CreateTable
CREATE TABLE "GithubOAuthNonce" (
    "nonce" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GithubOAuthNonce_pkey" PRIMARY KEY ("nonce")
);

-- CreateIndex
CREATE INDEX "GithubOAuthNonce_expiresAt_idx" ON "GithubOAuthNonce"("expiresAt");
