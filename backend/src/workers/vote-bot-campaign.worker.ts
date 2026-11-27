import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../modules/prisma/prisma.service';
import { RedisService } from '../modules/redis/redis.service';

type CampaignRow = {
  id: bigint;
  pollId: bigint;
  roundId: bigint | null;
  contestantId: bigint;
  artistId: bigint;
  totalAmount: number;
  appliedAmount: number;
  durationSeconds: number;
  botNames: unknown;
  startedAt: Date;
  endsAt: Date;
  poll?: { id: bigint; title: string; slug: string | null; config: unknown } | null;
  contestant?: {
    artist?: { id: bigint; name: string; photoUrl: string | null } | null;
  } | null;
};

/** Stable synthetic id so live feed counts each bot name as an active fan. */
const publicFanId = (name: string) => {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i += 1) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `f${(hash >>> 0).toString(16)}`;
};

@Injectable()
export class VoteBotCampaignWorker implements OnModuleDestroy {
  private readonly logger = new Logger(VoteBotCampaignWorker.name);
  private interval?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async start() {
    if (this.interval) {
      return;
    }

    this.interval = setInterval(() => {
      this.tick().catch((error) => this.logger.error(error));
    }, 3000);

    await this.tick();
    this.logger.log('Vote bot campaign worker started');
  }

  async tick() {
    if (this.running) {
      return;
    }

    this.running = true;
    try {
      const campaigns = (await this.prisma.voteBotCampaign.findMany({
        where: { status: 'running' },
        orderBy: { id: 'asc' },
        take: 25,
        include: {
          poll: { select: { id: true, title: true, slug: true, config: true } },
          contestant: {
            include: { artist: { select: { id: true, name: true, photoUrl: true } } },
          },
        },
      })) as CampaignRow[];

      for (const campaign of campaigns) {
        await this.processCampaign(campaign);
      }
    } finally {
      this.running = false;
    }
  }

  private async processCampaign(campaign: CampaignRow) {
    const total = Number(campaign.totalAmount || 0);
    const applied = Number(campaign.appliedAmount || 0);
    const remaining = total - applied;
    const now = Date.now();
    const startedAt = new Date(campaign.startedAt).getTime();
    const endsAt = new Date(campaign.endsAt).getTime();
    const durationMs = Math.max(1000, endsAt - startedAt);
    const totalTicks = Math.max(1, Math.ceil(durationMs / 3000));
    const basePace = Math.max(1, Math.ceil(total / totalTicks));

    if (remaining <= 0) {
      await this.prisma.voteBotCampaign.update({
        where: { id: campaign.id },
        data: {
          appliedAmount: Math.min(total, applied),
          status: 'done',
        },
      });
      return;
    }

    if (now >= endsAt) {
      // Never dump a massive backlog in a single tick (e.g. after a restart).
      const finalChunk = Math.min(remaining, Math.max(1, Math.ceil(basePace * 1.5)));
      await this.emitVotes(campaign, finalChunk);
      const nextApplied = applied + finalChunk;
      await this.prisma.voteBotCampaign.update({
        where: { id: campaign.id },
        data: {
          appliedAmount: Math.min(total, nextApplied),
          status: nextApplied >= total ? 'done' : 'running',
        },
      });
      return;
    }

    const elapsed = Math.max(0, now - startedAt);
    const progress = Math.min(1, elapsed / durationMs);
    // Blend linear + ease-in-out so pacing stays natural without stalling at edges.
    const smooth = progress * progress * (3 - 2 * progress);
    const curved = progress * 0.4 + smooth * 0.6;
    const targetApplied = Math.min(total, Math.floor(total * curved));
    let due = targetApplied - applied;

    // Strictly respect the configured duration: never drip votes ahead of schedule.
    if (due <= 0) {
      return;
    }

    const ticksLeft = Math.max(1, Math.ceil((endsAt - now) / 3000));
    const dynamicPace = Math.max(basePace, Math.ceil(remaining / ticksLeft));
    const maxBurst = Math.max(1, Math.ceil(dynamicPace * 1.6));
    if (due > 1) {
      due = Math.max(1, Math.round(due * (0.85 + Math.random() * 0.3)));
    }
    due = Math.min(due, maxBurst, remaining);

    if (due <= 0) {
      return;
    }

    await this.emitVotes(campaign, due);
    const nextApplied = applied + due;
    await this.prisma.voteBotCampaign.update({
      where: { id: campaign.id },
      data: {
        appliedAmount: nextApplied,
        status: nextApplied >= total ? 'done' : 'running',
      },
    });
  }

  private async emitVotes(campaign: CampaignRow, amount: number) {
    const names = Array.isArray(campaign.botNames)
      ? (campaign.botNames as string[])
      : [];
    const pollId = campaign.pollId.toString();
    const roundId = campaign.roundId ? campaign.roundId.toString() : '';
    const roundKey = roundId || '_root';
    const contestantId = campaign.contestantId.toString();
    const artistId = campaign.artistId.toString();
    const artistName = campaign.contestant?.artist?.name || 'Artista';
    const pollTitle = campaign.poll?.title || '';
    const pollSlug = campaign.poll?.slug || '';
    const pollConfig =
      campaign.poll?.config && typeof campaign.poll.config === 'object'
        ? (campaign.poll.config as Record<string, unknown>)
        : {};
    const pollYear = Number(pollConfig.year || new Date().getFullYear());
    const counterKey = `votes:poll:${pollId}:round:${roundKey}`;
    const rankingKey = `ranking:poll:${pollId}:round:${roundKey}`;
    const channel = `poll:${pollId}:votes`;
    const campaignId = campaign.id.toString();

    // Mostly 1 vote (like a normal fan), sometimes 2–3 so it looks natural.
    let left = amount;
    const packets: Array<{ amount: number; name: string }> = [];
    while (left > 0) {
      const chunk =
        Math.random() < 0.72
          ? 1
          : Math.min(left, 1 + Math.floor(Math.random() * 2));
      const name =
        names.length > 0
          ? names[Math.floor(Math.random() * names.length)]
          : `Fan${Math.floor(Math.random() * 9000) + 1000}`;
      packets.push({ amount: chunk, name });
      left -= chunk;
    }

    const multi = this.redis.client.multi();
    multi.hincrby(counterKey, contestantId, amount);
    multi.zincrby(rankingKey, amount, contestantId);

    for (const packet of packets) {
      const createdAt = new Date().toISOString();
      // Ledger stays anonymous + tagged for moderation; live feed sees a normal fan.
      const anonymousId = `anon:${campaignId}:${packet.name}`;
      const publicUserId = publicFanId(packet.name);
      multi.xadd(
        'votes:stream',
        'MAXLEN',
        '~',
        '1000000',
        '*',
        'pollId',
        pollId,
        'roundId',
        roundId,
        'contestantId',
        contestantId,
        'artistId',
        artistId,
        'userId',
        '',
        'username',
        '',
        'userDisplayName',
        packet.name,
        'userPhotoUrl',
        '',
        'anonymousId',
        anonymousId,
        'ipHash',
        '',
        'voteScope',
        '',
        'amount',
        String(packet.amount),
        'pointsSpent',
        '0',
        'isAnonymous',
        '1',
        'botCampaignId',
        campaignId,
        'createdAt',
        createdAt,
      );
      multi.publish(
        channel,
        JSON.stringify({
          type: 'vote_delta',
          pollId,
          pollTitle,
          pollSlug,
          pollYear,
          roundId: roundId || null,
          contestantId,
          artistId,
          artistName,
          userId: publicUserId,
          username: packet.name,
          userDisplayName: packet.name,
          userPhotoUrl: null,
          amount: packet.amount,
          pointsSpent: packet.amount,
          isAnonymous: false,
          staffVote: false,
          botCampaignId: campaignId,
          createdAt,
        }),
      );
    }

    await multi.exec();
  }

  async onModuleDestroy() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }
}
