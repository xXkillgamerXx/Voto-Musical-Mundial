import { Injectable, NotFoundException } from '@nestjs/common';
import { PollStatus } from '@prisma/client';
import { pollLookupWhere } from '../../common/poll-lookup';
import { serialize } from '../../common/serialize';
import { presentSongContestant } from '../../common/vote-subject';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const POLLS_CACHE_SECONDS = 90;

const withCountdownEnd = <T extends {
  activeEndAt?: Date | null;
  config?: unknown;
  rounds?: Array<{ id: bigint | number | string; status: string; endsAt?: Date | null }>;
}>(poll: T): T => {
  const config =
    poll.config && typeof poll.config === 'object' && !Array.isArray(poll.config)
      ? (poll.config as Record<string, unknown>)
      : {};
  const activeRoundId = String(config.activeRoundId || '');
  const rounds = Array.isArray(poll.rounds) ? poll.rounds : [];
  const liveRound =
    rounds.find((round) => String(round.id) === activeRoundId) ||
    rounds.find((round) => round.status === PollStatus.live) ||
    null;

  if (liveRound?.endsAt) {
    return { ...poll, activeEndAt: liveRound.endsAt };
  }

  return poll;
};

@Injectable()
export class PollsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async findAll(limit = 100) {
    const key = `cache:polls:${limit}`;
    const cached = await this.redis.client.get(key);
    if (cached) return JSON.parse(cached);

    const polls = await this.prisma.poll.findMany({
      take: Math.min(limit, 200),
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        rounds: { orderBy: { createdAt: 'asc' } },
      },
    });
    const payload = serialize(polls.map((poll) => withCountdownEnd(poll)));

    await this.redis.client.set(key, JSON.stringify(payload), 'EX', POLLS_CACHE_SECONDS);
    return payload;
  }

  async live(limit = 12) {
    const polls = await this.prisma.poll.findMany({
      take: Math.min(limit, 50),
      where: { status: { in: [PollStatus.live, PollStatus.selecting_winners] } },
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        rounds: { orderBy: { createdAt: 'asc' } },
      },
    });

    return serialize(polls.map((poll) => withCountdownEnd(poll)));
  }

  async findOne(id: string) {
    const poll = await this.prisma.poll.findFirst({
      where: pollLookupWhere(id),
      include: {
        category: true,
        rounds: { orderBy: { createdAt: 'asc' } },
        contestants: {
          include: { artist: true, song: true, album: true },
          orderBy: [{ matchGroup: 'asc' }, { matchOrder: 'asc' }, { order: 'asc' }],
        },
      },
    });

    if (!poll) {
      throw new NotFoundException('La votacion no existe.');
    }

    const payload = serialize(withCountdownEnd(poll));
    return {
      ...payload,
      contestants: (payload.contestants || []).map((contestant) => presentSongContestant(contestant)),
    };
  }

  async getResults(pollId: string, roundId?: string) {
    const poll = await this.prisma.poll.findFirst({
      where: pollLookupWhere(pollId),
      select: { id: true, voteSubject: true },
    });
    if (!poll) throw new NotFoundException('La votacion no existe.');

    const resolvedRoundId = roundId ? BigInt(Number(roundId) || 0) : null;
    const rankingKey = `ranking:poll:${poll.id.toString()}:round:${resolvedRoundId?.toString() || '_root'}`;
    const redisRanking = await this.redis.client.zrevrange(rankingKey, 0, -1, 'WITHSCORES');
    const redisScores = new Map<string, number>();

    for (let index = 0; index < redisRanking.length; index += 2) {
      redisScores.set(redisRanking[index], Number(redisRanking[index + 1] || 0));
    }

    const contestants = await this.prisma.contestant.findMany({
      where: { pollId: poll.id, roundId: resolvedRoundId },
      include: { artist: true, song: true, album: true },
      orderBy: [{ matchGroup: 'asc' }, { matchOrder: 'asc' }, { order: 'asc' }],
    });

    const results = contestants
      .map((contestant) => {
        const presented = contestant.songId || contestant.albumId
          ? presentSongContestant(serialize(contestant))
          : serialize(contestant);
        const redisVotes = redisScores.get(contestant.id.toString()) || 0;
        const votes = Number(contestant.votes) + redisVotes;
        const manualVotes = Number(contestant.manualVotes);
        return {
          id: contestant.id.toString(),
          contestantId: contestant.id.toString(),
          artistId: String(presented.artistId),
          songId: contestant.songId ? contestant.songId.toString() : null,
          artist: presented.artist,
          totalVotes: votes + manualVotes,
          matchGroup: contestant.matchGroup,
          matchOrder: contestant.matchOrder,
          order: contestant.order,
        };
      })
      .sort((current, next) => next.totalVotes - current.totalVotes);

    const totalVotes = results.reduce((sum, result) => sum + result.totalVotes, 0);

    return {
      pollId: poll.id.toString(),
      roundId: resolvedRoundId?.toString() || null,
      totalVotes,
      leaderArtistId: results[0]?.artistId || null,
      leaderVotes: results[0]?.totalVotes || 0,
      results: results.map((result, index) => ({
        ...result,
        rank: index + 1,
        percent: totalVotes ? (result.totalVotes / totalVotes) * 100 : 0,
      })),
      updatedAt: new Date().toISOString(),
    };
  }
}
