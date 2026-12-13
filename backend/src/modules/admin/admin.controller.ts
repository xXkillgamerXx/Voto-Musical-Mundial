import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PollStatus, Prisma, RoundType, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readdir, stat, unlink } from 'fs/promises';
import { diskStorage } from 'multer';
import { basename, extname, join, resolve, sep } from 'path';
import { normalizeSlug, pollLookupWhere } from '../../common/poll-lookup';
import { serialize } from '../../common/serialize';
import { contestantOptionKey, normalizeVoteSubject } from '../../common/vote-subject';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { MetricsService } from '../metrics/metrics.service';
import { DailyRewardsConfigService } from '../rewards/daily-rewards-config.service';
import { ShareVoteBoostConfigService } from '../rewards/share-vote-boost-config.service';
import { AppDownloadConfigService } from '../settings/app-download-config.service';
import { FanStoreConfigService } from '../settings/fan-store-config.service';
import { PrivacyConfigService } from '../settings/privacy-config.service';
import { TermsConfigService } from '../settings/terms-config.service';
import { AdminPushService } from './admin-push.service';
import { LifecycleNotifyService } from './lifecycle-notify.service';
import { ModerationService } from './moderation.service';
import { VoteBotCampaignService } from './vote-bot-campaign.service';
import { AdjustManualVotesDto } from './dto/adjust-manual-votes.dto';

const toBigInt = (value?: string | number | bigint | null) => BigInt(Number(value || 0));
const toDate = (value: unknown) => {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};
const endDateFor = (body: any) => {
  if (Object.prototype.hasOwnProperty.call(body, 'endsAt')) return toDate(body.endsAt);
  if (Object.prototype.hasOwnProperty.call(body, 'endAt')) return toDate(body.endAt);
  if (Object.prototype.hasOwnProperty.call(body, 'end_at')) return toDate(body.end_at);
  return undefined;
};
const statusFor = (value: unknown) =>
  Object.values(PollStatus).includes(value as PollStatus) ? (value as PollStatus) : PollStatus.draft;
const roundTypeFor = (value: unknown) =>
  Object.values(RoundType).includes(value as RoundType) ? (value as RoundType) : RoundType.standard;
const artistKindFor = (value: unknown) => (value === 'group' ? 'group' : 'solo');
const contestantInclude = { artist: true, song: true, album: true } as const;
const allowedUploadTypes = new Set(['poll-banner', 'artist-banner', 'artist-profile', 'category-certificate', 'news-cover', 'news-image', 'news-file']);
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const allowedNewsFileTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']);
const adminUploadsPath = join(process.cwd(), 'uploads', 'admin');
const uploadTypeFor = (value: unknown) => {
  const type = String(value || '');
  if (!allowedUploadTypes.has(type)) {
    throw new BadRequestException('Tipo de subida invalido.');
  }

  return type;
};
const newsMediaTypes = ['news-cover', 'news-file', 'news-image'] as const;
const mediaKindFor = (filename: string, mimetypeHint = '') => {
  const name = String(filename || '').toLowerCase();
  const hint = String(mimetypeHint || '').toLowerCase();
  if (hint.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(name)) return 'video';
  if (hint.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|svg)$/i.test(name)) return 'image';
  return 'file';
};
const safeAdminUploadAbsolute = (type: string, filename: string) => {
  const safeType = uploadTypeFor(type);
  const safeName = basename(String(filename || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new BadRequestException('Nombre de archivo invalido.');
  }
  const absolute = resolve(join(adminUploadsPath, safeType, safeName));
  const root = resolve(adminUploadsPath) + sep;
  if (!absolute.startsWith(root)) {
    throw new BadRequestException('Ruta de archivo invalida.');
  }
  return { type: safeType, filename: safeName, absolute };
};

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.admin, UserRole.superadmin, UserRole.owner)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly metrics: MetricsService,
    private readonly dailyRewardsConfig: DailyRewardsConfigService,
    private readonly shareVoteBoostConfig: ShareVoteBoostConfigService,
    private readonly termsConfig: TermsConfigService,
    private readonly privacyConfig: PrivacyConfigService,
    private readonly appDownloadConfig: AppDownloadConfigService,
    private readonly fanStoreConfig: FanStoreConfigService,
    private readonly adminPush: AdminPushService,
    private readonly voteBotCampaigns: VoteBotCampaignService,
    private readonly lifecycleNotify: LifecycleNotifyService,
    private readonly moderation: ModerationService,
  ) {}

  @Get('metrics')
  async metricsSnapshot() {
    const base = this.metrics.snapshot();

    let votesStreamLength = 0;
    try {
      votesStreamLength = await this.redis.client.xlen('votes:stream');
    } catch {
      votesStreamLength = 0;
    }

    const [polls, users, artists, comments, votes] = await Promise.all([
      this.prisma.poll.count(),
      this.prisma.user.count(),
      this.prisma.artist.count(),
      this.prisma.comment.count({ where: { deletedAt: null } }),
      this.prisma.voteLedger.count(),
    ]);

    return {
      ...base,
      votesStreamLength,
      db: { polls, users, artists, comments, votes },
    };
  }

  private songProfile(body: any, title: string) {
    const status = ['active', 'draft', 'hidden'].includes(String(body?.status || ''))
      ? String(body.status)
      : 'active';
    return {
      title,
      coverUrl: String(body?.coverUrl || body?.image || '').trim() || null,
      metadata: {
        banner: String(body?.banner || '').trim(),
        bio: String(body?.bio || '').trim(),
        bioEn: String(body?.bioEn || '').trim(),
        slug: String(body?.slug || '').trim(),
        slugEn: String(body?.slugEn || '').trim(),
        country: String(body?.country || '').trim(),
        status,
      },
    };
  }

  private songInclude() {
    return {
      artist: { select: { id: true, name: true, kind: true, photoUrl: true, country: true } },
      album: {
        select: {
          id: true,
          title: true,
          coverUrl: true,
          artistId: true,
          artist: { select: { id: true, name: true, kind: true, photoUrl: true } },
        },
      },
    };
  }

  private async songAlbumLink(body: any, fallbackArtistId: bigint) {
    if (body?.albumId === undefined) {
      return { artistId: fallbackArtistId, albumId: undefined as bigint | null | undefined };
    }
    const value = String(body.albumId || '').trim();
    if (!value) {
      return { artistId: fallbackArtistId, albumId: null };
    }
    const album = await this.prisma.album.findUnique({
      where: { id: toBigInt(value) },
      select: { id: true, artistId: true },
    });
    if (!album) {
      throw new NotFoundException('El álbum no existe.');
    }
    return { artistId: album.artistId, albumId: album.id };
  }

  private presentSong(song: any) {
    const metadata = song?.metadata && typeof song.metadata === 'object' && !Array.isArray(song.metadata)
      ? song.metadata
      : {};
    return {
      ...metadata,
      ...song,
      image: song.coverUrl || '',
      coverUrl: song.coverUrl || '',
    };
  }

  private async clearArtistListCache() {
    try {
      const keys = await this.redis.client.keys('cache:artists*');
      if (keys.length) {
        await this.redis.client.del(...keys);
      }
    } catch {
      // The list cache expires on its own.
    }
  }

  private async publishPollState(pollId: bigint | string, payload: Record<string, unknown>) {
    try {
      await this.redis.client.publish(
        `poll:${pollId.toString()}:state`,
        JSON.stringify({ ...payload, at: new Date().toISOString() }),
      );
    } catch {
      // Realtime es best-effort: si Redis falla, el estado igual queda en la base.
    }
  }

  private async publishUserEvent(userId: bigint | string, payload: Record<string, unknown>) {
    try {
      await this.redis.client.publish(
        `user:${userId.toString()}:events`,
        JSON.stringify({ ...payload, at: new Date().toISOString() }),
      );
    } catch {
      // Best-effort: el regalo igual queda como notificacion en la base.
    }
  }

  private async fillVersusByes(
    tx: Prisma.TransactionClient,
    pollId: bigint,
    roundId: bigint,
  ) {
    const contestants = await tx.contestant.findMany({
      where: { pollId, roundId },
      orderBy: [{ matchGroup: 'asc' }, { matchOrder: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }],
    });
    const grouped = new Map<number, typeof contestants>();
    const unpaired: typeof contestants = [];

    for (const contestant of contestants) {
      if (contestant.matchGroup > 0) {
        const group = grouped.get(contestant.matchGroup) || [];
        group.push(contestant);
        grouped.set(contestant.matchGroup, group);
      } else {
        unpaired.push(contestant);
      }
    }

    const incompleteGroups = [...grouped.entries()]
      .filter(([, members]) => members.length === 1)
      .sort(([current], [next]) => current - next);

    for (const [groupNumber] of incompleteGroups) {
      const nextContestant = unpaired.shift();
      if (!nextContestant) {
        break;
      }
      await tx.contestant.update({
        where: { id: nextContestant.id },
        data: { matchGroup: groupNumber, matchOrder: 1 },
      });
    }

    let nextGroup = Math.max(0, ...contestants.map((contestant) => contestant.matchGroup), 0);
    for (let index = 0; index < unpaired.length; index += 2) {
      nextGroup += 1;
      await tx.contestant.update({
        where: { id: unpaired[index].id },
        data: { matchGroup: nextGroup, matchOrder: 0 },
      });
      if (unpaired[index + 1]) {
        await tx.contestant.update({
          where: { id: unpaired[index + 1].id },
          data: { matchGroup: nextGroup, matchOrder: 1 },
        });
      }
    }
  }

  private async syncDraftRoundWithWinners(
    tx: Prisma.TransactionClient,
    pollId: bigint,
    currentRoundId: bigint,
    winnerIds: string[],
  ) {
    const rounds = await tx.round.findMany({
      where: { pollId },
      orderBy: { createdAt: 'asc' },
    });
    const currentIndex = rounds.findIndex((round) => round.id === currentRoundId);
    const nextRound = currentIndex >= 0 ? rounds[currentIndex + 1] : null;

    if (!nextRound || nextRound.status !== PollStatus.draft) {
      return;
    }

    const existing = await tx.contestant.findMany({
      where: { pollId, roundId: nextRound.id },
    });
    const source = await tx.contestant.findMany({
      where: { pollId, roundId: currentRoundId },
    });
    const presentIds = new Set(existing.map((contestant) => contestantOptionKey(contestant)));

    for (const winnerId of winnerIds) {
      const key = String(winnerId);
      if (presentIds.has(key)) {
        continue;
      }

      const sourceRow = source.find((contestant) => contestantOptionKey(contestant) === key);
      const artistId = sourceRow?.artistId || (/^\d+$/.test(key) ? toBigInt(key) : null);
      if (!artistId) {
        continue;
      }

      await tx.contestant.create({
        data: {
          pollId,
          roundId: nextRound.id,
          artistId,
          songId: sourceRow?.songId || null,
          albumId: sourceRow?.albumId || null,
          votes: 0n,
          manualVotes: 0n,
          matchGroup: 0,
          matchOrder: 0,
          order: presentIds.size,
          metadata: {},
        },
      });
      presentIds.add(key);
    }

    if (nextRound.type === RoundType.versus) {
      await this.fillVersusByes(tx, pollId, nextRound.id);
    }
  }

  @Get('uploads')
  async listUploads(
    @Query('type') typeValue?: string,
    @Query('q') qValue?: string,
    @Query('kind') kindValue?: string,
    @Query('page') pageValue?: string,
    @Query('limit') limitValue?: string,
  ) {
    const { publicAdminUploadPath } = await import('../../common/optimize-upload');
    const requestedType = String(typeValue || '').trim();
    const types = requestedType
      ? [uploadTypeFor(requestedType)]
      : [...newsMediaTypes];
    const query = String(qValue || '').trim().toLowerCase();
    const kindFilter = String(kindValue || '').trim().toLowerCase();
    const page = Math.max(1, Number(pageValue || 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(limitValue || 36) || 36));

    const items: Array<{
      type: string;
      filename: string;
      url: string;
      kind: string;
      size: number;
      modifiedAt: string | null;
    }> = [];

    for (const type of types) {
      const folder = join(adminUploadsPath, type);
      if (!existsSync(folder)) continue;
      let names: string[] = [];
      try {
        names = await readdir(folder);
      } catch {
        continue;
      }
      for (const filename of names) {
        if (!filename || filename.startsWith('.')) continue;
        if (query && !filename.toLowerCase().includes(query)) continue;
        const absolute = join(folder, filename);
        let size = 0;
        let modifiedAt: string | null = null;
        try {
          const info = await stat(absolute);
          if (!info.isFile()) continue;
          size = Number(info.size || 0);
          modifiedAt = info.mtime ? info.mtime.toISOString() : null;
        } catch {
          continue;
        }
        const kind = mediaKindFor(filename);
        if (kindFilter && kindFilter !== 'all' && kind !== kindFilter) continue;
        items.push({
          type,
          filename,
          url: publicAdminUploadPath(type, filename),
          kind,
          size,
          modifiedAt,
        });
      }
    }

    items.sort((a, b) => {
      const am = a.modifiedAt || '';
      const bm = b.modifiedAt || '';
      if (am === bm) return a.filename.localeCompare(b.filename);
      return bm.localeCompare(am);
    });

    const total = items.length;
    const start = (page - 1) * limit;
    return serialize({
      items: items.slice(start, start + limit),
      total,
      page,
      limit,
      types,
    });
  }

  @Delete('uploads/:type/:filename')
  async deleteUpload(@Param('type') typeValue: string, @Param('filename') filenameValue: string) {
    const { type, filename, absolute } = safeAdminUploadAbsolute(typeValue, filenameValue);
    if (!existsSync(absolute)) {
      throw new NotFoundException('Archivo no encontrado.');
    }
    try {
      await unlink(absolute);
    } catch {
      throw new BadRequestException('No se pudo borrar el archivo.');
    }
    return serialize({ ok: true, type, filename });
  }

  @Post('uploads/:type')
  @Roles(UserRole.admin, UserRole.superadmin, UserRole.owner, UserRole.author)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (request, _file, callback) => {
          try {
            const type = uploadTypeFor(request.params?.type);
            const destination = join(adminUploadsPath, type);

            if (!existsSync(destination)) {
              mkdirSync(destination, { recursive: true });
            }

            callback(null, destination);
          } catch (error) {
            callback(error as Error, '');
          }
        },
        filename: (_request, file, callback) => {
          const extension = extname(file.originalname || '').toLowerCase() || '.jpg';
          const rawBase = String(file.originalname || '')
            .replace(extname(file.originalname || ''), '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 80);
          const base = rawBase || 'upload';
          // Keep a readable title-based name when the client sends one (news covers/files).
          callback(null, `${base}-${Date.now()}-${randomUUID().slice(0, 8)}${extension}`);
        },
      }),
      limits: { fileSize: 80 * 1024 * 1024 },
      fileFilter: (request, file, callback) => {
        const type = String(request.params?.type || '');
        const allowed = type === 'news-file' ? allowedNewsFileTypes : allowedImageTypes;
        if (!allowed.has(file.mimetype)) {
          callback(
            new BadRequestException(
              type === 'news-file'
                ? 'Solo se permiten JPG, PNG, WEBP, GIF, MP4 o WEBM.'
                : 'Solo se permiten imagenes JPG, PNG o WEBP.',
            ),
            false,
          );
          return;
        }

        callback(null, true);
      },
    }),
  )
  async uploadImage(
    @Param('type') typeValue: string,
    @UploadedFile() file: any,
    @CurrentUser() user?: { role?: string },
  ) {
    const type = uploadTypeFor(typeValue);
    const role = String(user?.role || '').toLowerCase();
    if (
      role === 'author' &&
      type !== 'news-file' &&
      type !== 'news-cover' &&
      type !== 'news-image'
    ) {
      throw new ForbiddenException('Los autores solo pueden subir archivos de noticias.');
    }

    if (!file) {
      throw new BadRequestException('No se recibio ninguna imagen.');
    }

    const absolutePath = join(adminUploadsPath, type, file.filename);
    const { optimizeNewsUpload, publicAdminUploadPath } = await import('../../common/optimize-upload');
    const optimized = await optimizeNewsUpload({
      type,
      absolutePath,
      filename: file.filename,
      mimetype: file.mimetype,
    });
    const path = publicAdminUploadPath(type, optimized.filename);

    return {
      url: path,
      path,
    };
  }

  @Get('dashboard')
  async dashboard() {
    const [polls, users, artists, missions] = await Promise.all([
      this.prisma.poll.findMany({ take: 100, orderBy: { createdAt: 'desc' }, include: { category: true } }),
      this.prisma.user.findMany({ take: 100, orderBy: { createdAt: 'desc' } }),
      this.prisma.artist.findMany({ take: 100, orderBy: { createdAt: 'desc' } }),
      this.prisma.mission.findMany({ take: 100, orderBy: [{ order: 'asc' }, { createdAt: 'desc' }] }),
    ]);
    return serialize({ polls, users, artists, missions });
  }

  @Get('nav-counts')
  async navCounts() {
    const [openAlerts, pendingDenuncias, pendingComments] = await Promise.all([
      this.moderation.openAlertsCount(),
      this.prisma.contentReport.count({ where: { status: 'pending' } }),
      this.moderation.pendingCommentsCount(),
    ]);
    return serialize({ openAlerts, pendingDenuncias, pendingComments });
  }

  @Get('users')
  async users(
    @Query('limit') limit = '20',
    @Query('page') page = '1',
    @Query('search') search = '',
    @Query('role') role = '',
    @Query('sort') sort = 'newest',
    @Query('accountStatus') accountStatus = '',
  ) {
    const query = String(search || '').trim();
    const roleFilter = String(role || '').trim().toLowerCase();
    const sortKey = String(sort || 'newest').trim().toLowerCase();
    const statusFilter = String(accountStatus || '').trim().toLowerCase();
    const pageSize = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const currentPage = Math.max(Number(page) || 1, 1);
    const skip = (currentPage - 1) * pageSize;
    const validRoles = new Set(Object.values(UserRole));

    let where: Record<string, unknown> = {
      ...(validRoles.has(roleFilter as UserRole) ? { role: roleFilter as UserRole } : {}),
      ...(query
        ? {
            OR: [
              { displayName: { contains: query, mode: 'insensitive' as const } },
              { username: { contains: query, mode: 'insensitive' as const } },
              { email: { contains: query, mode: 'insensitive' as const } },
              ...(/^\d+$/.test(query) ? [{ id: BigInt(query) }] : []),
            ],
          }
        : {}),
    };

    if (statusFilter === 'blocked' || statusFilter === 'active') {
      const blockedIds = await this.moderation.getActiveBlockedUserIds();
      if (statusFilter === 'blocked') {
        if (!blockedIds.length) {
          return serialize({
            items: [],
            total: 0,
            page: currentPage,
            pageSize,
            totalPages: 1,
          });
        }
        where = { ...where, id: { in: blockedIds.map((id) => BigInt(id)) } };
      } else if (blockedIds.length) {
        where = { ...where, id: { notIn: blockedIds.map((id) => BigInt(id)) } };
      }
    }

    const orderBy =
      sortKey === 'oldest'
        ? { createdAt: 'asc' as const }
        : sortKey === 'points_desc'
          ? { points: 'desc' as const }
          : sortKey === 'points_asc'
            ? { points: 'asc' as const }
            : sortKey === 'name'
              ? { displayName: 'asc' as const }
              : { createdAt: 'desc' as const };

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        take: pageSize,
        skip,
        orderBy,
      }),
    ]);

    const blockMap = await this.moderation.getActiveUserBlocks(
      items.map((user) => user.id.toString()),
    );

    const enrichedItems = items.map((user) => {
      const block = blockMap[user.id.toString()] || null;
      return {
        ...user,
        accountStatus: block?.blocked ? 'blocked' : 'active',
        accountBlock: block,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return serialize({
      items: enrichedItems,
      total,
      page: currentPage,
      pageSize,
      totalPages,
    });
  }

  @Patch('users/:id')
  async updateUser(@Param('id') id: string, @Body() body: any) {
    const userId = toBigInt(id);
    const requestedPoints = body.points === undefined ? undefined : toBigInt(body.points);

    const result = await this.prisma.$transaction(async (tx) => {
      const currentUser = await tx.user.findUnique({ where: { id: userId } });
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          role: body.role,
          points: requestedPoints,
          displayName: body.displayName,
          username: body.username,
        },
      });

      const pointsDelta = requestedPoints === undefined || !currentUser
        ? BigInt(0)
        : requestedPoints - currentUser.points;

      if (currentUser && pointsDelta > BigInt(0)) {
        await tx.notification.create({
          data: {
            userId,
            type: 'admin_points_gift',
            payload: {
              amount: pointsDelta.toString(),
              pointsBefore: currentUser.points.toString(),
              pointsAfter: updatedUser.points.toString(),
              title: 'Te enviaron un regalo',
              message: `Recibiste ${pointsDelta.toString()} puntos de regalo.`,
            },
          },
        });
      }

      return { updatedUser, pointsDelta };
    });

    if (result.pointsDelta > BigInt(0)) {
      const giftTitle = 'Te enviaron un regalo';
      const giftMessage = `Recibiste ${result.pointsDelta.toString()} puntos de regalo.`;

      await this.publishUserEvent(userId, {
        type: 'points_gift',
        amount: result.pointsDelta.toString(),
        points: Number(result.updatedUser.points),
        title: giftTitle,
        message: giftMessage,
      });

      await this.adminPush.sendGiftToUser(userId, {
        title: giftTitle,
        body: giftMessage,
        amount: result.pointsDelta.toString(),
      });
    }

    return serialize(result.updatedUser);
  }

  @Delete('users/:id')
  async deleteUser(@Param('id') id: string, @CurrentUser() actor: { id?: bigint | number | string }) {
    const userId = toBigInt(id);
    const actorId = actor?.id == null ? '' : String(actor.id);

    if (actorId && actorId === String(userId)) {
      throw new BadRequestException('No puedes eliminar tu propia cuenta desde el admin.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('El usuario no existe.');
    }

    if (user.role === UserRole.owner) {
      throw new BadRequestException('No se puede eliminar una cuenta owner.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { referredById: userId },
        data: { referredById: null },
      });
      await tx.user.delete({ where: { id: userId } });
    });

    return { ok: true, id: String(userId) };
  }

  @Get('artists')
  async artists(
    @Query('limit') limit = '250',
    @Query('offset') offset = '0',
    @Query('kind') kind = '',
  ) {
    const take = Math.min(Math.max(Number(limit) || 250, 1), 500);
    const skip = Math.max(Number(offset) || 0, 0);
    const kindFilter = kind === 'solo' || kind === 'group' ? kind : undefined;
    const linkedArtist = {
      id: true,
      name: true,
      photoUrl: true,
      country: true,
      slug: true,
      kind: true,
    } as const;
    const rows = await this.prisma.artist.findMany({
      take,
      skip,
      where: kindFilter ? { kind: kindFilter } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        songs: {
          orderBy: { title: 'asc' },
          select: { id: true, title: true, coverUrl: true },
        },
        memberOf: {
          include: { group: { select: linkedArtist } },
        },
        groupMembers: {
          include: { member: { select: linkedArtist } },
          orderBy: { member: { name: 'asc' } },
        },
      },
    });
    return serialize(rows.map(({ memberOf, groupMembers, songs, ...artist }) => ({
      ...artist,
      songs,
      bands: memberOf.map((row) => row.group),
      members: groupMembers.map((row) => row.member),
    })));
  }

  @Post('artists')
  async createArtist(@Body() body: any) {
    const slug = normalizeSlug(body?.slug) || normalizeSlug(body?.name) || null;
    const slugEn = normalizeSlug(body?.slugEn) || slug || null;
    const metadata = {
      ...(body && typeof body === 'object' ? body : {}),
      bioEn: String(body?.bioEn || '').trim(),
      slugEn: slugEn || '',
    };
    const artist = await this.prisma.artist.create({
      data: {
        name: body.name,
        slug,
        photoUrl: body.photoUrl || body.imageUrl || null,
        country: body.country || null,
        genre: body.genre || null,
        kind: artistKindFor(body.kind),
        followersCount: toBigInt(body.followersCount || 0),
        totalVotes: toBigInt(body.totalVotes || 0),
        popularityScore: toBigInt(body.popularityScore || 0),
        metadata,
      },
    });
    await this.clearArtistListCache();
    return serialize(artist);
  }

  @Patch('artists/:id')
  async updateArtist(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('El artista no existe.');
    }
    const currentMeta =
      current.metadata && typeof current.metadata === 'object' && !Array.isArray(current.metadata)
        ? (current.metadata as Record<string, unknown>)
        : {};
    const nextSlug =
      body?.slug !== undefined
        ? (normalizeSlug(body.slug) || null)
        : current.slug;
    const nextSlugEn =
      body?.slugEn !== undefined
        ? (normalizeSlug(body.slugEn) || nextSlug || '')
        : normalizeSlug(currentMeta.slugEn) || nextSlug || '';
    const metadata = {
      ...currentMeta,
      ...(body && typeof body === 'object' ? body : {}),
      bioEn: String(body?.bioEn ?? currentMeta.bioEn ?? '').trim(),
      slugEn: nextSlugEn || '',
    };
    const nextKind = body.kind === undefined ? current.kind : artistKindFor(body.kind);
    const artist = await this.prisma.artist.update({
      where: { id: toBigInt(id) },
      data: {
        name: body.name,
        slug: body.slug !== undefined ? nextSlug : undefined,
        photoUrl: body.photoUrl || body.imageUrl,
        country: body.country,
        genre: body.genre,
        kind: nextKind,
        followersCount: body.followersCount === undefined ? undefined : toBigInt(body.followersCount),
        totalVotes: body.totalVotes === undefined ? undefined : toBigInt(body.totalVotes),
        popularityScore: body.popularityScore === undefined ? undefined : toBigInt(body.popularityScore),
        metadata,
      },
    });

    if (nextKind === 'solo') {
      await this.prisma.artistMember.deleteMany({ where: { groupId: artist.id } });
    } else {
      await this.prisma.artistMember.deleteMany({ where: { memberId: artist.id } });
    }

    await this.clearArtistListCache();
    return serialize(artist);
  }

  @Get('artists/:id/members')
  async artistMembers(@Param('id') id: string) {
    const groupId = toBigInt(id);
    const rows = await this.prisma.artistMember.findMany({
      where: { groupId },
      include: {
        member: true,
      },
      orderBy: { member: { name: 'asc' } },
    });
    return serialize(rows.map((row) => row.member));
  }

  @Put('artists/:id/members')
  async setArtistMembers(@Param('id') id: string, @Body() body: any) {
    const group = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) } });
    if (!group) {
      throw new NotFoundException('El artista no existe.');
    }
    if (group.kind !== 'group') {
      throw new BadRequestException('Solo una banda puede tener miembros.');
    }

    const rawMemberIds: unknown[] = Array.isArray(body?.memberIds) ? body.memberIds : [];
    const memberIds: string[] = [...new Set(
      rawMemberIds
        .map((memberId) => String(memberId || '').trim())
        .filter((memberId) => /^\d+$/.test(memberId) && memberId !== group.id.toString()),
    )];
    const members = memberIds.length
      ? await this.prisma.artist.findMany({ where: { id: { in: memberIds.map((memberId) => toBigInt(memberId)) } } })
      : [];

    if (members.length !== memberIds.length) {
      throw new BadRequestException('Hay un artista que no existe.');
    }
    if (members.some((member) => member.kind === 'group')) {
      throw new BadRequestException('Una banda no puede ser miembro de otra.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.artistMember.deleteMany({ where: { groupId: group.id } });
      if (members.length) {
        await tx.artistMember.createMany({
          data: members.map((member) => ({ groupId: group.id, memberId: member.id })),
        });
      }
    });

    await this.clearArtistListCache();
    return serialize(members);
  }

  @Get('artists/:id/bands')
  async artistBands(@Param('id') id: string) {
    const rows = await this.prisma.artistMember.findMany({
      where: { memberId: toBigInt(id) },
      include: { group: true },
      orderBy: { group: { name: 'asc' } },
    });
    return serialize(rows.map((row) => row.group));
  }

  @Put('artists/:id/bands')
  async setArtistBands(@Param('id') id: string, @Body() body: any) {
    const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) } });
    if (!artist) {
      throw new NotFoundException('El artista no existe.');
    }
    if (artist.kind === 'group') {
      throw new BadRequestException('Una banda se vincula desde sus músicos.');
    }

    const rawBandIds: unknown[] = Array.isArray(body?.bandIds) ? body.bandIds : [];
    const bandIds: string[] = [...new Set(
      rawBandIds
        .map((bandId) => String(bandId || '').trim())
        .filter((bandId) => /^\d+$/.test(bandId)),
    )];
    const bands = bandIds.length
      ? await this.prisma.artist.findMany({
        where: { id: { in: bandIds.map((bandId) => toBigInt(bandId)) }, kind: 'group' },
      })
      : [];
    if (bands.length !== bandIds.length) {
      throw new BadRequestException('Hay una banda que no existe.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.artistMember.deleteMany({ where: { memberId: artist.id } });
      if (bands.length) {
        await tx.artistMember.createMany({
          data: bands.map((band) => ({ groupId: band.id, memberId: artist.id })),
        });
      }
    });

    await this.clearArtistListCache();
    return serialize(bands);
  }

  @Get('artists/:id/songs')
  async artistSongs(@Param('id') id: string) {
    const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) }, select: { id: true } });
    if (!artist) {
      throw new NotFoundException('El artista no existe.');
    }
    return serialize(await this.prisma.song.findMany({
      where: { artistId: artist.id },
      orderBy: { title: 'asc' },
      include: this.songInclude(),
    }));
  }

  @Post('artists/:id/songs')
  async createArtistSong(@Param('id') id: string, @Body() body: any) {
    const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) } });
    if (!artist) {
      throw new NotFoundException('El artista no existe.');
    }
    const title = String(body?.title || '').trim();
    if (!title) {
      throw new BadRequestException('La canción necesita un título.');
    }
    const link = await this.songAlbumLink(body, artist.id);
    const song = await this.prisma.song.create({
      data: {
        artistId: link.artistId,
        ...(link.albumId ? { albumId: link.albumId } : {}),
        ...this.songProfile(body, title),
      },
      include: this.songInclude(),
    });
    return serialize(this.presentSong(song));
  }

  @Get('songs/:id')
  async song(@Param('id') id: string) {
    const song = await this.prisma.song.findUnique({
      where: { id: toBigInt(id) },
      include: this.songInclude(),
    });
    if (!song) {
      throw new NotFoundException('La canción no existe.');
    }
    return serialize(this.presentSong(song));
  }

  @Get('songs')
  async songs(@Query('limit') limit = '20', @Query('offset') offset = '0') {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 500);
    const skip = Math.max(Number(offset) || 0, 0);
    return serialize(await this.prisma.song.findMany({
      take,
      skip,
      orderBy: { title: 'asc' },
      include: this.songInclude(),
    }));
  }

  @Patch('songs/:id')
  async updateSong(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.song.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('La canción no existe.');
    }
    const title = body?.title === undefined ? current.title : String(body.title || '').trim();
    if (!title) {
      throw new BadRequestException('La canción necesita un título.');
    }
    let artistId = current.artistId;
    let albumId = current.albumId;
    if (body?.albumId !== undefined) {
      const link = await this.songAlbumLink(body, artistId);
      artistId = link.artistId;
      albumId = link.albumId ?? null;
    } else if (body?.artistId !== undefined && String(body.artistId || '').trim()) {
      const owner = await this.prisma.artist.findUnique({ where: { id: toBigInt(body.artistId) }, select: { id: true } });
      if (!owner) {
        throw new NotFoundException('El artista no existe.');
      }
      artistId = owner.id;
      if (albumId) {
        const album = await this.prisma.album.findUnique({ where: { id: albumId }, select: { artistId: true } });
        if (album && album.artistId !== artistId) albumId = null;
      }
    }
    const song = await this.prisma.song.update({
      where: { id: current.id },
      data: {
        artistId,
        albumId,
        ...this.songProfile(body, title),
      },
      include: this.songInclude(),
    });
    return serialize(this.presentSong(song));
  }

  @Delete('songs/:id')
  async deleteSong(@Param('id') id: string) {
    const song = await this.prisma.song.findUnique({ where: { id: toBigInt(id) } });
    if (!song) {
      throw new NotFoundException('La canción no existe.');
    }
    const used = await this.prisma.contestant.count({ where: { songId: song.id } });
    if (used) {
      throw new BadRequestException('Esa canción ya está en una votación.');
    }
    await this.prisma.song.delete({ where: { id: song.id } });
    return { ok: true };
  }

  @Get('artists/:id/albums')
  async artistAlbums(@Param('id') id: string) {
    const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) }, select: { id: true } });
    if (!artist) {
      throw new NotFoundException('El artista no existe.');
    }
    const rows = await this.prisma.album.findMany({
      where: { artistId: artist.id },
      orderBy: { title: 'asc' },
      include: { artist: { select: { id: true, name: true, kind: true, photoUrl: true } } },
    });
    return serialize(rows.map((album) => this.presentSong(album)));
  }

  @Post('artists/:id/albums')
  async createArtistAlbum(@Param('id') id: string, @Body() body: any) {
    const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(id) } });
    if (!artist) {
      throw new NotFoundException('El artista no existe.');
    }
    const title = String(body?.title || '').trim();
    if (!title) {
      throw new BadRequestException('El álbum necesita un título.');
    }
    const album = await this.prisma.album.create({
      data: {
        artistId: artist.id,
        ...this.songProfile(body, title),
      },
      include: {
        artist: { select: { id: true, name: true, kind: true, photoUrl: true, country: true } },
        songs: { orderBy: { title: 'asc' }, select: { id: true, title: true, coverUrl: true, artistId: true } },
      },
    });
    return serialize(this.presentSong(album));
  }

  @Get('albums/:id')
  async album(@Param('id') id: string) {
    const album = await this.prisma.album.findUnique({
      where: { id: toBigInt(id) },
      include: {
        artist: { select: { id: true, name: true, kind: true, photoUrl: true, country: true } },
        songs: { orderBy: { title: 'asc' }, select: { id: true, title: true, coverUrl: true, artistId: true } },
      },
    });
    if (!album) {
      throw new NotFoundException('El álbum no existe.');
    }
    return serialize(this.presentSong(album));
  }

  @Get('albums')
  async albums(@Query('limit') limit = '20', @Query('offset') offset = '0') {
    const take = Math.min(Math.max(Number(limit) || 20, 1), 500);
    const skip = Math.max(Number(offset) || 0, 0);
    const rows = await this.prisma.album.findMany({
      take,
      skip,
      orderBy: { title: 'asc' },
      include: { artist: { select: { id: true, name: true, kind: true, photoUrl: true, country: true } } },
    });
    return serialize(rows.map((album) => this.presentSong(album)));
  }

  @Patch('albums/:id')
  async updateAlbum(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.album.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('El álbum no existe.');
    }
    const title = body?.title === undefined ? current.title : String(body.title || '').trim();
    if (!title) {
      throw new BadRequestException('El álbum necesita un título.');
    }
    let artistId = current.artistId;
    if (body?.artistId !== undefined && String(body.artistId || '').trim()) {
      const owner = await this.prisma.artist.findUnique({ where: { id: toBigInt(body.artistId) }, select: { id: true } });
      if (!owner) {
        throw new NotFoundException('El artista no existe.');
      }
      artistId = owner.id;
    }
    const album = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.album.update({
        where: { id: current.id },
        data: {
          artistId,
          ...this.songProfile(body, title),
        },
        include: {
          artist: { select: { id: true, name: true, kind: true, photoUrl: true, country: true } },
          songs: { orderBy: { title: 'asc' }, select: { id: true, title: true, coverUrl: true, artistId: true } },
        },
      });
      if (artistId !== current.artistId) {
        await tx.song.updateMany({ where: { albumId: current.id }, data: { artistId } });
      }
      return updated;
    });
    return serialize(this.presentSong(album));
  }

  @Delete('albums/:id')
  async deleteAlbum(@Param('id') id: string) {
    const album = await this.prisma.album.findUnique({ where: { id: toBigInt(id) } });
    if (!album) {
      throw new NotFoundException('El álbum no existe.');
    }
    await this.prisma.album.delete({ where: { id: album.id } });
    return { ok: true };
  }

  @Delete('artists/:id')
  async deleteArtist(@Param('id') id: string) {
    await this.prisma.artist.delete({ where: { id: toBigInt(id) } });
    return { ok: true };
  }

  @Get('poll-categories')
  async categories() {
    const rows = await this.prisma.pollCategory.findMany({ orderBy: [{ order: 'asc' }, { createdAt: 'desc' }] });
    return serialize(
      rows.map((category) => {
        const metadata =
          category.metadata && typeof category.metadata === 'object' && !Array.isArray(category.metadata)
            ? (category.metadata as Record<string, unknown>)
            : {};
        return {
          ...metadata,
          ...category,
          nameEn: String(metadata.nameEn || '').trim(),
        };
      }),
    );
  }

  @Post('poll-categories')
  async createCategory(@Body() body: any) {
    const metadata = {
      ...(body && typeof body === 'object' ? body : {}),
      nameEn: String(body?.nameEn || '').trim(),
      year: body?.year,
      icon: body?.icon,
      visual: body?.visual,
    };
    return serialize(await this.prisma.pollCategory.create({
      data: { slug: body.slug || null, name: body.name, description: body.description || null, active: body.active !== false, order: Number(body.order || 0), metadata },
    }));
  }

  @Patch('poll-categories/:id')
  async updateCategory(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.pollCategory.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('La categoria no existe.');
    }
    const currentMeta =
      current.metadata && typeof current.metadata === 'object' && !Array.isArray(current.metadata)
        ? (current.metadata as Record<string, unknown>)
        : {};
    const metadata = {
      ...currentMeta,
      ...(body && typeof body === 'object' ? body : {}),
      nameEn: String(body?.nameEn ?? currentMeta.nameEn ?? '').trim(),
    };
    return serialize(await this.prisma.pollCategory.update({
      where: { id: toBigInt(id) },
      data: { slug: body.slug, name: body.name, description: body.description, active: body.active, order: body.order === undefined ? undefined : Number(body.order), metadata },
    }));
  }

  @Delete('poll-categories/:id')
  async deleteCategory(@Param('id') id: string) {
    await this.prisma.pollCategory.delete({ where: { id: toBigInt(id) } });
    return { ok: true };
  }

  @Get('polls')
  async polls(@Query('limit') limit = '100') {
    return serialize(await this.prisma.poll.findMany({
      take: Math.min(Number(limit) || 100, 500),
      orderBy: { createdAt: 'desc' },
      include: { category: true, rounds: { orderBy: { createdAt: 'asc' } }, contestants: { include: contestantInclude } },
    }));
  }

  private async assertSlugAvailable(slug: string, slugEn: string, excludeId?: bigint) {
    const keys = [slug, slugEn].filter(Boolean);
    if (!keys.length) return;

    for (const key of keys) {
      const clash = await this.prisma.poll.findFirst({
        where: {
          AND: [
            pollLookupWhere(key),
            excludeId ? { NOT: { id: excludeId } } : {},
          ],
        },
        select: { id: true, slug: true },
      });
      if (clash) {
        throw new ConflictException(`Ya existe una encuesta con el slug "${key}".`);
      }
    }

    if (slug && slugEn && slug === slugEn) {
      // Mismo valor en ES y EN es válido (una sola URL).
      return;
    }
  }

  @Post('polls')
  async createPoll(@Body() body: any) {
    try {
      const slug = normalizeSlug(body?.slug) || normalizeSlug(body?.title || body?.name) || null;
      const slugEn =
        normalizeSlug(body?.slugEn) ||
        normalizeSlug(body?.titleEn) ||
        slug ||
        null;

      await this.assertSlugAvailable(slug || '', slugEn || '');

      const rawCommentsMode = String(body?.commentsMode || 'open').trim().toLowerCase();
      const commentsMode =
        rawCommentsMode === 'moderated' || rawCommentsMode === 'disabled'
          ? rawCommentsMode
          : 'open';

      const voteSubject = normalizeVoteSubject(body?.voteSubject);
      const focusArtistId = voteSubject === 'song' && body?.focusArtistId
        ? toBigInt(body.focusArtistId)
        : null;

      const config = {
        ...(body && typeof body === 'object' ? body : {}),
        titleEn: String(body?.titleEn || '').trim(),
        descriptionEn: String(body?.descriptionEn || '').trim(),
        bodyEn: String(body?.bodyEn || '').trim(),
        slugEn: slugEn || '',
        commentsMode,
        voteSubject,
        focusArtistId: focusArtistId ? focusArtistId.toString() : '',
      };
      return serialize(await this.prisma.poll.create({
        data: {
          categoryId: body.categoryId ? toBigInt(body.categoryId) : null,
          slug,
          title: body.title || body.name,
          description: body.description || null,
          status: statusFor(body.status),
          type: roundTypeFor(body.type),
          voteSubject,
          focusArtistId,
          config,
          startsAt: toDate(body.startsAt || body.startAt),
          endsAt: toDate(body.endsAt || body.endAt),
          activeEndAt: toDate(body.activeEndAt),
        },
      }));
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException('Ya existe una encuesta con ese slug.');
      }
      throw error;
    }
  }

  @Patch('polls/:id')
  async updatePoll(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.poll.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('La votacion no existe.');
    }

    const currentConfig =
      current.config && typeof current.config === 'object' && !Array.isArray(current.config)
        ? (current.config as Record<string, unknown>)
        : {};

    const nextSlug =
      body?.slug !== undefined
        ? (normalizeSlug(body.slug) || null)
        : current.slug;
    const nextSlugEn =
      body?.slugEn !== undefined
        ? (normalizeSlug(body.slugEn) || normalizeSlug(body?.titleEn) || nextSlug || '')
        : normalizeSlug(currentConfig.slugEn) || nextSlug || '';

    if (body?.slug !== undefined || body?.slugEn !== undefined || body?.titleEn !== undefined) {
      await this.assertSlugAvailable(nextSlug || '', nextSlugEn || '', current.id);
    }

    const rawCommentsMode = String(
      body?.commentsMode ?? currentConfig.commentsMode ?? 'open',
    )
      .trim()
      .toLowerCase();
    const commentsMode =
      rawCommentsMode === 'moderated' || rawCommentsMode === 'disabled'
        ? rawCommentsMode
        : 'open';

    const nextSubject = body?.voteSubject !== undefined
      ? normalizeVoteSubject(body.voteSubject)
      : normalizeVoteSubject(current.voteSubject);
    const nextFocus = nextSubject !== 'song'
      ? null
      : body?.focusArtistId !== undefined
        ? (body.focusArtistId ? toBigInt(body.focusArtistId) : null)
        : current.focusArtistId;

    const nextConfig = {
      ...currentConfig,
      ...(body && typeof body === 'object' ? body : {}),
      titleEn: String(body?.titleEn ?? currentConfig.titleEn ?? '').trim(),
      descriptionEn: String(body?.descriptionEn ?? currentConfig.descriptionEn ?? '').trim(),
      bodyEn: String(body?.bodyEn ?? currentConfig.bodyEn ?? '').trim(),
      slugEn: nextSlugEn || '',
      commentsMode,
      voteSubject: nextSubject,
      focusArtistId: nextFocus ? nextFocus.toString() : '',
    };

    const poll = await this.prisma.poll.update({
      where: { id: toBigInt(id) },
      data: {
        categoryId: body.categoryId === undefined ? undefined : (body.categoryId ? toBigInt(body.categoryId) : null),
        slug: body.slug !== undefined ? nextSlug : undefined,
        title: body.title || body.name,
        description: body.description,
        status: body.status ? statusFor(body.status) : undefined,
        type: body.type ? roundTypeFor(body.type) : undefined,
        voteSubject: nextSubject,
        focusArtistId: nextFocus,
        config: nextConfig,
        startsAt: body.startsAt || body.startAt ? toDate(body.startsAt || body.startAt) : undefined,
        endsAt: body.endsAt || body.endAt ? toDate(body.endsAt || body.endAt) : undefined,
        activeEndAt: body.activeEndAt ? toDate(body.activeEndAt) : undefined,
      },
    });

    if (body.status) {
      await this.publishPollState(poll.id, {
        reason: 'poll_status',
        status: poll.status,
        activeRoundId: body.activeRoundId ? String(body.activeRoundId) : null,
      });
    } else {
      await this.publishPollState(poll.id, {
        reason: 'poll_config',
        hideCountdown: Boolean((nextConfig as Record<string, unknown>).hideCountdown),
        hideVoteCounts: Boolean((nextConfig as Record<string, unknown>).hideVoteCounts),
      });
    }

    return serialize(poll);
  }

  @Delete('polls/:id')
  async deletePoll(@Param('id') id: string) {
    await this.prisma.poll.delete({ where: { id: toBigInt(id) } });
    return { ok: true };
  }

  @Post('polls/:pollId/contestants')
  async createContestant(@Param('pollId') pollId: string, @Body() body: any) {
    const poll = await this.prisma.poll.findUnique({ where: { id: toBigInt(pollId) } });
    if (!poll) {
      throw new NotFoundException('La votacion no existe.');
    }

    const roundId = body.roundId ? toBigInt(body.roundId) : null;
    let artistId: bigint;
    let songId: bigint | null = null;
    let albumId: bigint | null = null;

    if (body.albumId) {
      const album = await this.prisma.album.findUnique({ where: { id: toBigInt(body.albumId) } });
      if (!album) {
        throw new NotFoundException('El álbum no existe.');
      }
      artistId = album.artistId;
      albumId = album.id;
      const duplicate = await this.prisma.contestant.findFirst({
        where: { pollId: poll.id, roundId, albumId },
      });
      if (duplicate) {
        throw new ConflictException('Ese álbum ya está en la ronda.');
      }
    } else if (body.songId) {
      const song = await this.prisma.song.findUnique({ where: { id: toBigInt(body.songId) } });
      if (!song) {
        throw new NotFoundException('La canción no existe.');
      }
      artistId = song.artistId;
      songId = song.id;
      const duplicate = await this.prisma.contestant.findFirst({
        where: { pollId: poll.id, roundId, songId },
      });
      if (duplicate) {
        throw new ConflictException('Esa canción ya está en la ronda.');
      }
    } else {
      if (!body.artistId) {
        throw new BadRequestException('Falta el artista.');
      }
      const artist = await this.prisma.artist.findUnique({ where: { id: toBigInt(body.artistId) } });
      if (!artist) {
        throw new NotFoundException('El artista no existe.');
      }
      artistId = artist.id;
      const duplicate = await this.prisma.contestant.findFirst({
        where: { pollId: poll.id, roundId, artistId, songId: null, albumId: null },
      });
      if (duplicate) {
        throw new ConflictException('Ese artista ya está en la ronda.');
      }
    }

    return serialize(await this.prisma.contestant.create({
      data: {
        pollId: poll.id,
        roundId,
        artistId,
        songId,
        albumId,
        votes: toBigInt(body.votes || 0),
        manualVotes: toBigInt(body.manualVotes || 0),
        matchGroup: Number(body.matchGroup || 0),
        matchOrder: Number(body.matchOrder || 0),
        order: Number(body.order || 0),
        metadata: body,
      },
      include: contestantInclude,
    }));
  }

  @Patch('polls/:pollId/contestants/:id')
  async updateContestant(@Param('id') id: string, @Body() body: any) {
    return serialize(await this.prisma.contestant.update({
      where: { id: toBigInt(id) },
      data: {
        votes: body.votes === undefined ? undefined : toBigInt(body.votes),
        manualVotes: body.manualVotes === undefined ? undefined : toBigInt(body.manualVotes),
        matchGroup: body.matchGroup === undefined ? undefined : Number(body.matchGroup || 0),
        matchOrder: body.matchOrder === undefined ? undefined : Number(body.matchOrder || 0),
        order: body.order === undefined ? undefined : Number(body.order || 0),
        metadata: body.metadata || body,
      },
      include: contestantInclude,
    }));
  }

  @Delete('polls/:pollId/contestants/:id')
  async deleteContestant(@Param('id') id: string) {
    await this.prisma.contestant.delete({ where: { id: toBigInt(id) } });
    return { ok: true };
  }

  @Get('polls/:pollId/rounds')
  async rounds(@Param('pollId') pollId: string) {
    return serialize(await this.prisma.round.findMany({ where: { pollId: toBigInt(pollId) }, orderBy: { createdAt: 'asc' }, include: { contestants: { include: contestantInclude } } }));
  }

  @Post('polls/:pollId/rounds')
  async createRound(@Param('pollId') pollId: string, @Body() body: any) {
    const config = {
      ...(body && typeof body === 'object' ? body : {}),
      titleEn: String(body?.titleEn || '').trim(),
    };
    return serialize(await this.prisma.round.create({
      data: { pollId: toBigInt(pollId), title: body.title || body.name || null, type: roundTypeFor(body.type), status: statusFor(body.status), config, startsAt: toDate(body.startsAt || body.startAt), endsAt: endDateFor(body) ?? null },
    }));
  }

  @Patch('polls/:pollId/rounds/:id')
  async updateRound(@Param('pollId') pollId: string, @Param('id') id: string, @Body() body: any) {
    const endsAt = endDateFor(body);
    const current = await this.prisma.round.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('La fase no existe.');
    }
    const currentConfig =
      current.config && typeof current.config === 'object' && !Array.isArray(current.config)
        ? (current.config as Record<string, unknown>)
        : {};
    const config = {
      ...currentConfig,
      ...(body && typeof body === 'object' ? body : {}),
      titleEn: String(body?.titleEn ?? currentConfig.titleEn ?? '').trim(),
    };

    const round = await this.prisma.round.update({
      where: { id: toBigInt(id) },
      data: { title: body.title || body.name, type: body.type ? roundTypeFor(body.type) : undefined, status: body.status ? statusFor(body.status) : undefined, config, startsAt: body.startsAt || body.startAt ? toDate(body.startsAt || body.startAt) : undefined, endsAt },
    });

    // Keep poll.activeEndAt aligned with the live round so public countdowns
    // do not keep showing a previous long deadline after an admin edit.
    if (endsAt && (round.status === PollStatus.live || current.status === PollStatus.live)) {
      await this.prisma.poll.update({
        where: { id: toBigInt(pollId) },
        data: { activeEndAt: endsAt },
      });
      const cacheKeys = await this.redis.client.keys('cache:polls:*');
      if (cacheKeys.length) {
        await this.redis.client.del(...cacheKeys);
      }
    }

    if (body.status) {
      await this.publishPollState(pollId, {
        reason: 'round_status',
        roundId: round.id.toString(),
        roundStatus: round.status,
      });
    }

    return serialize(round);
  }

  @Delete('polls/:pollId/rounds/:id')
  async deleteRound(@Param('pollId') pollId: string, @Param('id') id: string) {
    const round = await this.prisma.round.findFirst({
      where: {
        id: toBigInt(id),
        pollId: toBigInt(pollId),
      },
      select: { id: true, status: true },
    });

    if (!round) {
      throw new NotFoundException('La fase no existe.');
    }

    if (round.status !== PollStatus.draft) {
      throw new BadRequestException('Solo se puede eliminar una fase que aun no fue lanzada.');
    }

    await this.prisma.round.delete({ where: { id: round.id } });
    return { ok: true };
  }

  @Post('polls/:pollId/contestants/:id/manual-votes')
  async adjustManualVotes(
    @Param('pollId') pollId: string,
    @Param('id') id: string,
    @Body() body: AdjustManualVotesDto,
  ) {
    const amount = Math.trunc(Number(body.amount || 0));
    if (!amount) {
      throw new BadRequestException('La cantidad de votos debe ser distinta de cero.');
    }

    const contestant = await this.prisma.contestant.findUnique({ where: { id: toBigInt(id) } });
    if (!contestant || contestant.pollId !== toBigInt(pollId)) {
      throw new BadRequestException('El participante no existe.');
    }

    const currentVotes = Number(contestant.votes);
    const currentManual = Number(contestant.manualVotes);
    const nextTotal = currentVotes + currentManual + amount;
    if (nextTotal < 0) {
      throw new BadRequestException('Los votos no pueden quedar en negativo.');
    }

    let nextVotes = currentVotes;
    let nextManual = currentManual + amount;
    if (nextManual < 0) {
      nextVotes += nextManual;
      nextManual = 0;
    }

    const updated = await this.prisma.contestant.update({
      where: { id: contestant.id },
      data: {
        votes: BigInt(nextVotes),
        manualVotes: BigInt(nextManual),
      },
      include: contestantInclude,
    });

    await this.prisma.poll.update({
      where: { id: toBigInt(pollId) },
      data: { totalVotes: { increment: amount } },
    });

    return serialize(updated);
  }

  @Post('polls/:pollId/contestants/:id/bot-campaigns')
  async createBotCampaign(
    @Param('pollId') pollId: string,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.voteBotCampaigns.create({
      pollId,
      contestantId: id,
      amount: Number(body.amount || 0),
      botsCount: Number(body.botsCount || body.bots || 0),
      durationMinutes: Number(body.durationMinutes || body.duration || 0),
      createdBy: body.createdBy ? String(body.createdBy) : null,
    });
  }

  @Get('polls/:pollId/bot-campaigns')
  async listBotCampaigns(@Param('pollId') pollId: string) {
    return this.voteBotCampaigns.listForPoll(pollId);
  }

  @Get('bot-campaigns/:id')
  async getBotCampaign(@Param('id') id: string) {
    return this.voteBotCampaigns.getDetail(id);
  }

  @Post('bot-campaigns/:id/cancel')
  async cancelBotCampaign(@Param('id') id: string) {
    return this.voteBotCampaigns.cancel(id);
  }

  @Post('polls/:pollId/rounds/:roundId/finish')
  async finishRound(
    @Param('pollId') pollId: string,
    @Param('roundId') roundId: string,
    @Body() body: any,
  ) {
    const pollIdBig = toBigInt(pollId);
    const roundIdBig = toBigInt(roundId);
    const winnerIds: string[] = Array.isArray(body.winnerIds) ? body.winnerIds.map(String) : [];

    if (!winnerIds.length) {
      throw new BadRequestException('Debes seleccionar al menos un ganador.');
    }

    const round = await this.prisma.round.findUnique({ where: { id: roundIdBig } });
    if (!round) {
      throw new BadRequestException('La ronda no existe.');
    }

    const contestants = await this.prisma.contestant.findMany({
      where: { pollId: pollIdBig, roundId: roundIdBig },
    });

    await this.prisma.$transaction(async (tx) => {
      for (const contestant of contestants) {
        const winnerIndex = winnerIds.findIndex((winnerId) => {
          const key = String(winnerId);
          return key === contestantOptionKey(contestant)
            || key === contestant.artistId.toString()
            || key === contestant.id.toString();
        });
        const metadata = {
          ...((contestant.metadata as Record<string, unknown>) || {}),
          isWinner: winnerIndex >= 0,
          winnerRank: winnerIndex >= 0 ? winnerIndex + 1 : null,
        };
        await tx.contestant.update({ where: { id: contestant.id }, data: { metadata: metadata as any } });
      }

      const roundConfig = {
        ...((round.config as Record<string, unknown>) || {}),
        winnerIds,
        winnerCount: winnerIds.length,
        winnersSelectedAt: new Date().toISOString(),
      };
      await tx.round.update({
        where: { id: roundIdBig },
        data: { status: PollStatus.closed, config: roundConfig as any },
      });

      const poll = await tx.poll.findUnique({ where: { id: pollIdBig } });
      const pollConfig = {
        ...((poll?.config as Record<string, unknown>) || {}),
        activeRoundId: null,
        winnersStatus: 'pending',
      };
      await tx.poll.update({
        where: { id: pollIdBig },
        data: { status: PollStatus.selecting_winners, activeEndAt: null, config: pollConfig as any },
      });

      await this.syncDraftRoundWithWinners(tx, pollIdBig, roundIdBig, winnerIds);
    });

    await this.publishPollState(pollId, {
      reason: 'round_finished',
      roundId: roundId,
      status: PollStatus.selecting_winners,
      winnerIds,
    });

    return { ok: true, winnerIds };
  }

  @Post('polls/:pollId/rounds/:roundId/launch')
  async launchRound(@Param('pollId') pollId: string, @Param('roundId') roundId: string) {
    const pollIdBig = toBigInt(pollId);
    const roundIdBig = toBigInt(roundId);

    const rounds = await this.prisma.round.findMany({
      where: { pollId: pollIdBig },
      orderBy: { createdAt: 'asc' },
    });

    const index = rounds.findIndex((round) => round.id === roundIdBig);
    if (index === -1) {
      throw new NotFoundException('La ronda no existe.');
    }

    // Regla: no se puede lanzar una fase si una fase anterior no esta cerrada con ganadores.
    for (let i = 0; i < index; i += 1) {
      const previous = rounds[i];
      const winnerIds = ((previous.config as Record<string, unknown>)?.winnerIds as unknown[]) || [];
      if (previous.status !== PollStatus.closed || winnerIds.length === 0) {
        throw new BadRequestException('Debes elegir los ganadores de la fase anterior antes de lanzar esta.');
      }
    }

    const target = rounds[index];
    const shouldResetVotesOnLaunch = target.status === PollStatus.draft;

    await this.prisma.$transaction(async (tx) => {
      if (shouldResetVotesOnLaunch) {
        await tx.contestant.updateMany({
          where: { pollId: pollIdBig, roundId: roundIdBig },
          data: {
            votes: 0,
            manualVotes: 0,
          },
        });
      }

      for (const round of rounds) {
        if (round.id === roundIdBig) {
          const config = {
            ...((round.config as Record<string, unknown>) || {}),
            liveStartedAt: new Date().toISOString(),
          };
          await tx.round.update({ where: { id: round.id }, data: { status: PollStatus.live, config: config as any } });
        } else if (round.status === PollStatus.live) {
          await tx.round.update({ where: { id: round.id }, data: { status: PollStatus.closed } });
        }
      }

      const poll = await tx.poll.findUnique({ where: { id: pollIdBig } });
      const pollConfig = {
        ...((poll?.config as Record<string, unknown>) || {}),
        activeRoundId: target.id.toString(),
      };
      await tx.poll.update({
        where: { id: pollIdBig },
        data: { status: PollStatus.live, activeEndAt: target.endsAt, config: pollConfig as any },
      });
    });

    if (shouldResetVotesOnLaunch) {
      const pollKey = pollIdBig.toString();
      const roundKey = roundIdBig.toString();
      await this.redis.client.del(
        `votes:poll:${pollKey}:round:${roundKey}`,
        `ranking:poll:${pollKey}:round:${roundKey}`,
      );
    }

    await this.publishPollState(pollId, {
      reason: 'round_launched',
      roundId,
      status: PollStatus.live,
      activeRoundId: roundId,
    });

    this.lifecycleNotify.notifyPollLiveAsync(pollId);

    return { ok: true };
  }

  @Post('polls/:pollId/close')
  async closePoll(@Param('pollId') pollId: string) {
    const poll = await this.prisma.poll.findUnique({ where: { id: toBigInt(pollId) } });
    const pollConfig = {
      ...((poll?.config as Record<string, unknown>) || {}),
      activeRoundId: null,
    };

    const updated = await this.prisma.poll.update({
      where: { id: toBigInt(pollId) },
      data: { status: PollStatus.closed, activeEndAt: null, config: pollConfig as any },
    });

    await this.publishPollState(pollId, { reason: 'poll_closed', status: PollStatus.closed });

    this.lifecycleNotify.notifyPollResultsAsync(pollId);

    return serialize(updated);
  }

  @Post('polls/:pollId/rounds/:roundId/generate-versus')
  async generateVersus(@Param('pollId') pollId: string, @Param('roundId') roundId: string) {
    const contestants = await this.prisma.contestant.findMany({
      where: { pollId: toBigInt(pollId), roundId: toBigInt(roundId) },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    await this.prisma.$transaction(async (tx) => {
      let group = 0;
      for (let i = 0; i < contestants.length; i += 2) {
        group += 1;
        await tx.contestant.update({
          where: { id: contestants[i].id },
          data: { matchGroup: group, matchOrder: 0 },
        });
        if (contestants[i + 1]) {
          await tx.contestant.update({
            where: { id: contestants[i + 1].id },
            data: { matchGroup: group, matchOrder: 1 },
          });
        }
      }
    });

    await this.publishPollState(pollId, { reason: 'versus_generated', roundId });

    return { ok: true, groups: Math.ceil(contestants.length / 2) };
  }

  @Get('missions')
  async missions() {
    const rows = await this.prisma.mission.findMany({ orderBy: [{ order: 'asc' }, { createdAt: 'desc' }] });
    return serialize(
      rows.map((mission) => {
        const metadata =
          mission.metadata && typeof mission.metadata === 'object' && !Array.isArray(mission.metadata)
            ? (mission.metadata as Record<string, unknown>)
            : {};
        const visitUrls = Array.isArray(metadata.visitUrls)
          ? metadata.visitUrls.map((url) => String(url || '').trim()).filter(Boolean)
          : [];
        if (mission.actionUrl && !visitUrls.includes(mission.actionUrl)) {
          visitUrls.unshift(mission.actionUrl);
        }
        return {
          ...mission,
          titleEn: String(metadata.titleEn || '').trim(),
          descriptionEn: String(metadata.descriptionEn || '').trim(),
          category: String(metadata.category || 'general'),
          visitMode: String(metadata.visitMode || 'exact') === 'host' ? 'host' : 'exact',
          visitUrls: visitUrls.slice(0, 10),
        };
      }),
    );
  }

  @Post('missions')
  async createMission(@Body() body: any) {
    const metadata = {
      ...(body && typeof body === 'object' ? body : {}),
      titleEn: String(body?.titleEn || '').trim(),
      descriptionEn: String(body?.descriptionEn || '').trim(),
    };
    return serialize(await this.prisma.mission.create({
      data: {
        title: body.title,
        description: body.description || null,
        type: body.type || 'manual',
        icon: body.icon || null,
        actionUrl: body.actionUrl || null,
        rewardPoints: Number(body.rewardPoints || 0),
        target: Number(body.target || 1),
        active: body.active !== false,
        featured: Boolean(body.featured),
        order: Number(body.order || 0),
        metadata,
      },
    }));
  }

  @Patch('missions/:id')
  async updateMission(@Param('id') id: string, @Body() body: any) {
    const current = await this.prisma.mission.findUnique({ where: { id: toBigInt(id) } });
    if (!current) {
      throw new NotFoundException('La mision no existe.');
    }
    const currentMeta =
      current.metadata && typeof current.metadata === 'object' && !Array.isArray(current.metadata)
        ? (current.metadata as Record<string, unknown>)
        : {};
    const metadata = {
      ...currentMeta,
      ...(body && typeof body === 'object' ? body : {}),
      titleEn: String(body?.titleEn ?? currentMeta.titleEn ?? '').trim(),
      descriptionEn: String(body?.descriptionEn ?? currentMeta.descriptionEn ?? '').trim(),
    };
    return serialize(await this.prisma.mission.update({
      where: { id: toBigInt(id) },
      data: {
        title: body.title,
        description: body.description,
        type: body.type,
        icon: body.icon,
        actionUrl: body.actionUrl,
        rewardPoints: body.rewardPoints === undefined ? undefined : Number(body.rewardPoints),
        target: body.target === undefined ? undefined : Number(body.target),
        active: body.active,
        featured: body.featured,
        order: body.order === undefined ? undefined : Number(body.order),
        metadata,
      },
    }));
  }

  @Delete('missions/:id')
  async deleteMission(@Param('id') id: string) {
    await this.prisma.mission.delete({ where: { id: toBigInt(id) } });
    return { ok: true };
  }

  @Get('settings/daily-rewards')
  dailyRewardsSettings() {
    return this.dailyRewardsConfig.getSchedulePayload();
  }

  @Patch('settings/daily-rewards')
  updateDailyRewardsSettings(@Body() body: { days?: Array<{ day: number; points: number }> }) {
    return this.dailyRewardsConfig.updateSchedule(body?.days || []);
  }

  @Get('settings/share-vote-boost')
  shareVoteBoostSettings() {
    return this.shareVoteBoostConfig.getConfigPayload();
  }

  @Patch('settings/share-vote-boost')
  updateShareVoteBoostSettings(
    @Body() body: { enabled?: boolean; multiplier?: number; durationMinutes?: number },
  ) {
    return this.shareVoteBoostConfig.updateConfig(body || {});
  }

  @Get('settings/app-download')
  appDownloadSettings() {
    return this.appDownloadConfig.getConfigPayload();
  }

  @Patch('settings/app-download')
  updateAppDownloadSettings(
    @Body()
    body: {
      enabled?: boolean;
      playStoreUrl?: string;
      firstOpenRewardEnabled?: boolean;
      firstOpenRewardPoints?: number;
      androidEntryMode?: 'off' | 'redirect' | 'modal';
    },
  ) {
    return this.appDownloadConfig.updateConfig(body || {});
  }

  @Get('settings/terms')
  termsSettings() {
    return this.termsConfig.getSettings();
  }

  @Patch('settings/terms')
  updateTermsSettings(@Body() body: any) {
    return this.termsConfig.updateSettings(body || {});
  }

  @Get('settings/privacy')
  privacySettings() {
    return this.privacyConfig.getSettings();
  }

  @Patch('settings/privacy')
  updatePrivacySettings(@Body() body: any) {
    return this.privacyConfig.updateSettings(body || {});
  }

  @Get('settings/fan-store')
  fanStoreSettings() {
    return this.fanStoreConfig.getAdminPayload();
  }

  @Patch('settings/fan-store')
  updateFanStoreSettings(@Body() body: any) {
    return this.fanStoreConfig.updateConfig(body || {});
  }
}
