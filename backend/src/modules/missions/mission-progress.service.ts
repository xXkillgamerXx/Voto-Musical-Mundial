import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { serialize } from '../../common/serialize';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export const SERVER_MANAGED_MISSION_TYPES = new Set([
  'referral_signup',
  'referral_signup_milestone',
  'referral_first_vote',
  'referral_share',
  'daily_streak',
  'daily_login',
  'daily_open',
  'daily_view_polls',
  'daily_poll',
  'visit_page',
  'read_news',
  'comment_news',
  'enable_notifications',
  'follow_social',
  'like_social_post',
  'comment_social_post',
  'vote_count',
  'follow_artist',
  'complete_profile',
  'share_whatsapp',
  'share_facebook',
  'share_twitter',
  'share_instagram_story',
  'share_poll',
]);

export const MISSION_VISIT_TYPES = new Set([
  'visit_page',
  'read_news',
  'follow_social',
  'like_social_post',
  'comment_social_post',
]);

const SHARE_PLATFORM_MISSION_TYPES: Record<string, string> = {
  whatsapp: 'share_whatsapp',
  facebook: 'share_facebook',
  twitter: 'share_twitter',
  x: 'share_twitter',
  instagram: 'share_instagram_story',
  more: 'share_poll',
};

export type MissionFrequency = 'once' | 'daily' | 'weekly';

const asMeta = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export const utcDayKey = (date = new Date()) => date.toISOString().slice(0, 10);

/** ISO week key in UTC, e.g. 2026-W51 */
export const utcWeekKey = (date = new Date()) => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

export const missionFrequency = (
  mission: { type?: string | null; metadata?: unknown },
): MissionFrequency => {
  const type = String(mission.type || '').trim();
  const raw = String(asMeta(mission.metadata).frequency || '')
    .trim()
    .toLowerCase();
  if (raw === 'daily' || raw === 'weekly' || raw === 'once') {
    return raw;
  }
  if (type.startsWith('daily_')) {
    return 'daily';
  }
  return 'once';
};

export const periodKeyFor = (frequency: MissionFrequency, date = new Date()) => {
  if (frequency === 'daily') return utcDayKey(date);
  if (frequency === 'weekly') return utcWeekKey(date);
  return null;
};

export const periodTtlSeconds = (frequency: MissionFrequency) => {
  if (frequency === 'daily') return 2 * 86400;
  if (frequency === 'weekly') return 10 * 86400;
  return 7 * 86400;
};

/** True when a saved completion belongs to a previous daily/weekly window. */
export const completionOutOfPeriod = (
  frequency: MissionFrequency,
  completion: {
    progress?: number | null;
    completedAt?: Date | string | null;
    rewardedAt?: Date | string | null;
    updatedAt?: Date | string | null;
    createdAt?: Date | string | null;
  } | null | undefined,
  now = new Date(),
) => {
  if (!completion || frequency === 'once') return false;
  const current = periodKeyFor(frequency, now);
  if (!current) return false;
  const stamp =
    completion.rewardedAt ||
    completion.completedAt ||
    completion.updatedAt ||
    completion.createdAt;
  if (!stamp) {
    return Number(completion.progress || 0) > 0;
  }
  const stampDate = stamp instanceof Date ? stamp : new Date(stamp);
  if (Number.isNaN(stampDate.getTime())) return false;
  return periodKeyFor(frequency, stampDate) !== current;
};

export type MissionAwardResult = {
  awarded: boolean;
  progress: number;
  target: number;
  rewardPoints: number;
  title: string;
  pointsAfter: number | null;
  missionId: string;
};

@Injectable()
export class MissionProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  isServerManaged(type: string) {
    return SERVER_MANAGED_MISSION_TYPES.has(String(type || '').trim());
  }

  isVisitType(type: string) {
    return MISSION_VISIT_TYPES.has(String(type || '').trim());
  }

  async progressForTypes(userId: bigint, types: string[], increment = 1) {
    if (!types.length || increment <= 0) {
      return [];
    }

    const uniqueTypes = [...new Set(types.map((type) => String(type || '').trim()).filter(Boolean))];
    const missions = await this.prisma.mission.findMany({
      where: { active: true, type: { in: uniqueTypes } },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    const results: MissionAwardResult[] = [];
    for (const mission of missions) {
      results.push(await this.awardProgress(mission, userId, increment));
    }

    return results;
  }

  async progressForTypesInTx(
    tx: Prisma.TransactionClient,
    userId: bigint,
    types: string[],
    increment = 1,
  ) {
    if (!types.length || increment <= 0) {
      return [];
    }

    const uniqueTypes = [...new Set(types.map((type) => String(type || '').trim()).filter(Boolean))];
    const missions = await tx.mission.findMany({
      where: { active: true, type: { in: uniqueTypes } },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    const results: MissionAwardResult[] = [];
    for (const mission of missions) {
      results.push(await this.awardProgress(mission, userId, increment, tx));
    }

    return results;
  }

  async progressDailyForTypes(userId: bigint, types: string[]) {
    const uniqueTypes = [...new Set(types.map((type) => String(type || '').trim()).filter(Boolean))];
    if (!uniqueTypes.length) {
      return [];
    }

    const missions = await this.prisma.mission.findMany({
      where: { active: true, type: { in: uniqueTypes } },
      select: { type: true, metadata: true },
    });
    const frequencyByType = new Map(
      missions.map((mission) => [String(mission.type), missionFrequency(mission)] as const),
    );

    const pendingTypes: string[] = [];
    for (const type of uniqueTypes) {
      const frequency = frequencyByType.get(type) || (type.startsWith('daily_') ? 'daily' : 'daily');
      const period = periodKeyFor(frequency === 'once' ? 'daily' : frequency) || utcDayKey();
      const ttl = periodTtlSeconds(frequency === 'once' ? 'daily' : frequency);
      const redisKey = `mission:period:${type}:${userId.toString()}:${period}`;
      const inserted = await this.redis.client.set(redisKey, '1', 'EX', ttl, 'NX');
      if (inserted) {
        pendingTypes.push(type);
      }
    }

    if (!pendingTypes.length) {
      return [];
    }

    return this.progressForTypes(userId, pendingTypes, 1);
  }

  async trackLogin(userId: bigint) {
    return this.progressDailyForTypes(userId, ['daily_login']);
  }

  async trackAppOpen(userId: bigint) {
    return this.progressDailyForTypes(userId, ['daily_open']);
  }

  async trackPollView(userId: bigint) {
    return this.progressDailyForTypes(userId, ['daily_view_polls']);
  }

  async trackReferralShare(userId: bigint) {
    return this.progressDailyForTypes(userId, ['referral_share']);
  }

  async trackVote(userId: bigint, amount = 1) {
    const increment = Math.max(1, Math.floor(Number(amount) || 1));
    await this.progressDailyForTypes(userId, ['daily_poll']);
    await this.progressForTypes(userId, ['vote_count'], increment);
    await this.trackReferralFirstVote(userId);
  }

  async trackArtistFollow(userId: bigint) {
    return this.progressForTypes(userId, ['follow_artist'], 1);
  }

  async trackShareClaim(userId: bigint, platform?: string) {
    const normalized = String(platform || 'more').toLowerCase();
    const missionType = SHARE_PLATFORM_MISSION_TYPES[normalized] || 'share_poll';
    return this.progressForTypes(userId, [missionType, 'share_poll'], 1);
  }

  async trackNewsComment(userId: bigint) {
    return this.progressForTypes(userId, ['comment_news'], 1);
  }

  async trackNotificationsEnabled(userId: bigint) {
    return this.progressForTypes(userId, ['enable_notifications'], 1);
  }

  async trackProfileComplete(user: {
    id: bigint;
    username?: string | null;
    displayName?: string | null;
    photoUrl?: string | null;
    metadata?: unknown;
  }) {
    if (!this.isProfileComplete(user)) {
      return [];
    }

    const redisKey = `mission:profile-complete:${user.id.toString()}`;
    const inserted = await this.redis.client.set(redisKey, '1', 'NX');
    if (!inserted) {
      return [];
    }

    return this.progressForTypes(user.id, ['complete_profile'], 1);
  }

  isProfileComplete(user: {
    username?: string | null;
    displayName?: string | null;
    photoUrl?: string | null;
    metadata?: unknown;
  }) {
    const metadata =
      user.metadata && typeof user.metadata === 'object' && !Array.isArray(user.metadata)
        ? (user.metadata as Record<string, unknown>)
        : {};
    const username = String(user.username || '').trim();
    const displayName = String(user.displayName || '').trim();
    const photoUrl = String(user.photoUrl || '').trim();
    const country = String(metadata.country || '').trim();
    const bio = String(metadata.bio || '').trim();

    return Boolean(username.length >= 3 && displayName && photoUrl && country && bio);
  }

  private async trackReferralFirstVote(voterUserId: bigint) {
    const signup = await this.prisma.referralSignup.findFirst({
      where: { userId: voterUserId },
      select: { referrerId: true },
    });

    if (!signup?.referrerId) {
      return [];
    }

    const redisKey = `mission:referral-first-vote:${voterUserId.toString()}`;
    const inserted = await this.redis.client.set(redisKey, signup.referrerId.toString(), 'NX');
    if (!inserted) {
      return [];
    }

    return this.progressForTypes(signup.referrerId, ['referral_first_vote'], 1);
  }

  private async awardProgress(
    mission: {
      id: bigint;
      title: string;
      type?: string | null;
      metadata?: unknown;
      rewardPoints: number;
      target: number;
    },
    userId: bigint,
    increment: number,
    tx?: Prisma.TransactionClient,
  ): Promise<MissionAwardResult> {
    const result = await (tx
      ? this.runAwardInTx(tx, mission, userId, increment)
      : this.runAward(mission, userId, increment));

    const serialized = serialize({ missionId: mission.id.toString(), ...result });

    return {
      missionId: String(serialized.missionId),
      title: mission.title,
      target: Number(mission.target || 1),
      rewardPoints: Number(mission.rewardPoints || 0),
      awarded: Boolean(serialized.awarded),
      progress: Number(serialized.progress || 0),
      pointsAfter:
        serialized.pointsAfter == null ? null : Number(serialized.pointsAfter),
    };
  }

  private async runAward(
    mission: {
      id: bigint;
      title: string;
      type?: string | null;
      metadata?: unknown;
      rewardPoints: number;
      target: number;
    },
    userId: bigint,
    increment: number,
  ) {
    return this.prisma.$transaction(async (tx) => this.runAwardInTx(tx, mission, userId, increment));
  }

  private async runAwardInTx(
    tx: Prisma.TransactionClient,
    mission: {
      id: bigint;
      title: string;
      type?: string | null;
      metadata?: unknown;
      rewardPoints: number;
      target: number;
    },
    userId: bigint,
    increment: number,
  ) {
    let existing = await tx.missionCompletion.findUnique({
      where: { missionId_userId: { missionId: mission.id, userId } },
    });

    const frequency = missionFrequency(mission);
    const target = Math.max(1, Number(mission.target || 1));

    if (existing && completionOutOfPeriod(frequency, existing)) {
      existing = await tx.missionCompletion.update({
        where: { id: existing.id },
        data: {
          progress: 0,
          completedAt: null,
          rewardedAt: null,
        },
      });
    }

    // Stale reward after target was raised: keep progress, clear completion flags.
    if (existing?.rewardedAt && Number(existing.progress || 0) < target) {
      existing = await tx.missionCompletion.update({
        where: { id: existing.id },
        data: { completedAt: null, rewardedAt: null },
      });
    }

    if (existing?.rewardedAt && Number(existing.progress || 0) >= target) {
      return { awarded: false, progress: target, pointsAfter: null };
    }

    const nextProgress = Math.min(
      target,
      Math.max(0, Number(existing?.progress || 0) + Math.max(1, increment)),
    );

    const completion = existing
      ? await tx.missionCompletion.update({
          where: { id: existing.id },
          data: { progress: nextProgress },
        })
      : await tx.missionCompletion.create({
          data: {
            missionId: mission.id,
            userId,
            progress: nextProgress,
          },
        });

    if (nextProgress < target) {
      return { awarded: false, progress: nextProgress, pointsAfter: null };
    }

    const updatedUser = await tx.user.update({
      where: { id: userId },
      data: { points: { increment: mission.rewardPoints } },
    });

    await tx.notification.create({
      data: {
        userId,
        type: 'mission_completed',
        payload: {
          title: 'Mision completada',
          message: `Completaste "${mission.title}" y ganaste ${mission.rewardPoints} puntos.`,
          missionId: mission.id.toString(),
          missionTitle: mission.title,
          rewardPoints: mission.rewardPoints,
          pointsAfter: updatedUser.points.toString(),
          url: '/notificaciones',
        },
      },
    });

    await tx.missionCompletion.update({
      where: { id: completion.id },
      data: {
        progress: target,
        completedAt: new Date(),
        rewardedAt: new Date(),
      },
    });

    return {
      awarded: true,
      progress: target,
      pointsAfter: updatedUser.points,
    };
  }
}
