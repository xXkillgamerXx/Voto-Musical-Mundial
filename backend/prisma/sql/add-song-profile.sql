-- Extra profile fields for a song: banner, bio, slugs, country, status.
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "metadata" JSONB NOT NULL DEFAULT '{}';
