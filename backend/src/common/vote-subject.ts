export type VoteSubject = 'artist' | 'group' | 'song';

export const normalizeVoteSubject = (value: unknown): VoteSubject => {
  const raw = String(value || 'artist').trim().toLowerCase();
  if (raw === 'group' || raw === 'band' || raw === 'banda') return 'group';
  if (raw === 'song' || raw === 'songs' || raw === 'cancion' || raw === 'canciones') return 'song';
  return 'artist';
};

export const contestantOptionKey = (contestant: {
  artistId?: bigint | number | string | null;
  songId?: bigint | number | string | null;
  albumId?: bigint | number | string | null;
}) => {
  if (contestant.songId !== null && contestant.songId !== undefined && String(contestant.songId) !== '') {
    return `song:${contestant.songId.toString()}`;
  }
  if (contestant.albumId !== null && contestant.albumId !== undefined && String(contestant.albumId) !== '') {
    return `album:${contestant.albumId.toString()}`;
  }
  return String(contestant.artistId ?? '');
};

type PresentableContestant = {
  artistId?: bigint | number | string | null;
  songId?: bigint | number | string | null;
  albumId?: bigint | number | string | null;
  song?: { title?: string | null; coverUrl?: string | null } | null;
  album?: { title?: string | null; coverUrl?: string | null } | null;
  artist?: Record<string, unknown> | null;
};

/** Song options stay distinct in the existing vote UI, which keys each card by artistId. */
export const presentSongContestant = <T extends PresentableContestant>(contestant: T): T => {
  const song = contestant.song;
  const album = contestant.album;
  if (!song && !album) return contestant;

  const ownerName = String(contestant.artist?.name || '');
  const cover = (song?.coverUrl || album?.coverUrl || (contestant.artist?.photoUrl as string | null) || null);

  return {
    ...contestant,
    artistId: contestantOptionKey(contestant),
    artist: contestant.artist
      ? {
          ...contestant.artist,
          name: song?.title || album?.title || ownerName,
          photoUrl: cover,
          group: ownerName,
          fandom: ownerName,
        }
      : contestant.artist,
  };
};
