-- Align existing databases with schema.prisma: Prisma generates UUIDv7 IDs client-side.
ALTER TABLE "Developer" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "Skill" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "Project" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "Cv" ALTER COLUMN "id" DROP DEFAULT;
