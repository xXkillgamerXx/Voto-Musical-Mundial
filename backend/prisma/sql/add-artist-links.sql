-- Link bands (artist.kind = group), members, and songs.
-- Song polls store the option on contestants.song_id.
-- Artist polls keep one option per artist; song polls keep one option per song.

ALTER TABLE "artists" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'solo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'artists_kind_check'
  ) THEN
    ALTER TABLE "artists"
      ADD CONSTRAINT "artists_kind_check" CHECK ("kind" IN ('solo', 'group'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "artists_kind_idx" ON "artists"("kind");

CREATE TABLE IF NOT EXISTS "artist_members" (
  "id" BIGSERIAL PRIMARY KEY,
  "group_id" BIGINT NOT NULL,
  "member_id" BIGINT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "artist_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "artist_members_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "artist_members_group_id_member_id_key" ON "artist_members"("group_id", "member_id");
CREATE INDEX IF NOT EXISTS "artist_members_member_id_idx" ON "artist_members"("member_id");

CREATE TABLE IF NOT EXISTS "songs" (
  "id" BIGSERIAL PRIMARY KEY,
  "artist_id" BIGINT NOT NULL,
  "title" TEXT NOT NULL,
  "cover_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "songs_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "songs_artist_id_idx" ON "songs"("artist_id");

ALTER TABLE "polls" ADD COLUMN IF NOT EXISTS "vote_subject" TEXT NOT NULL DEFAULT 'artist';
ALTER TABLE "polls" ADD COLUMN IF NOT EXISTS "focus_artist_id" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'polls_vote_subject_check'
  ) THEN
    ALTER TABLE "polls"
      ADD CONSTRAINT "polls_vote_subject_check" CHECK ("vote_subject" IN ('artist', 'group', 'song'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'polls_focus_artist_id_fkey'
  ) THEN
    ALTER TABLE "polls"
      ADD CONSTRAINT "polls_focus_artist_id_fkey"
      FOREIGN KEY ("focus_artist_id") REFERENCES "artists"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "contestants" ADD COLUMN IF NOT EXISTS "song_id" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contestants_song_id_fkey'
  ) THEN
    ALTER TABLE "contestants"
      ADD CONSTRAINT "contestants_song_id_fkey"
      FOREIGN KEY ("song_id") REFERENCES "songs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "contestants_song_id_idx" ON "contestants"("song_id");
CREATE INDEX IF NOT EXISTS "contestants_poll_id_round_id_artist_id_idx" ON "contestants"("poll_id", "round_id", "artist_id");

-- The old unique (poll, round, artist) blocks several songs by the same artist.
DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'contestants'
    AND con.contype = 'u'
    AND pg_get_constraintdef(con.oid) ILIKE '%poll_id%'
    AND pg_get_constraintdef(con.oid) ILIKE '%artist_id%'
    AND pg_get_constraintdef(con.oid) NOT ILIKE '%song_id%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE contestants DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "contestants_artist_option_key"
  ON "contestants" ("poll_id", "round_id", "artist_id")
  WHERE "song_id" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "contestants_song_option_key"
  ON "contestants" ("poll_id", "round_id", "song_id")
  WHERE "song_id" IS NOT NULL;
