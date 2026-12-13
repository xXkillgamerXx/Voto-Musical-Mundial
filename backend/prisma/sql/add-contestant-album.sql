ALTER TABLE "contestants" ADD COLUMN IF NOT EXISTS "album_id" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contestants_album_id_fkey'
  ) THEN
    ALTER TABLE "contestants"
      ADD CONSTRAINT "contestants_album_id_fkey"
      FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "contestants_album_id_idx" ON "contestants"("album_id");
