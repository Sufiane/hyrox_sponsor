-- AlterTable
ALTER TABLE "athletes" ADD COLUMN     "country" TEXT,
ADD COLUMN     "country_public" BOOLEAN NOT NULL DEFAULT false;

-- Prisma does not model CHECK constraints; they make malformed codes and public-without-country unrepresentable.
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_country_format_check" CHECK ("country" IS NULL OR "country" ~ '^[A-Z]{2}$');
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_country_public_requires_country_check" CHECK ("country_public" = false OR "country" IS NOT NULL);
