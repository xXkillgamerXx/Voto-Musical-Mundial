CREATE TABLE IF NOT EXISTS "albums" (
  "id" BIGSERIAL PRIMARY KEY,
  "artist_id" BIGINT NOT NULL,
  "title" TEXT NOT NULL,
  "cover_url" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "albums_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "albums_artist_id_idx" ON "albums"("artist_id");

ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "album_id" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'songs_album_id_fkey'
  ) THEN
    ALTER TABLE "songs"
      ADD CONSTRAINT "songs_album_id_fkey"
      FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "songs_album_id_idx" ON "songs"("album_id");
