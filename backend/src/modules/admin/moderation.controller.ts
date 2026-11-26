import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Request } from 'express';
import { serialize } from '../../common/serialize';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ModerationService } from './moderation.service';
import { ModerationDictionaryService } from './moderation-dictionary.service';
import {
  TestModerationDictionaryDto,
  UpdateModerationDictionaryDto,
} from './dto/update-moderation-dictionary.dto';

@Controller('admin/moderation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.admin, UserRole.superadmin, UserRole.owner)
export class ModerationController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly dictionary: ModerationDictionaryService,
  ) {}

  private actorFrom(request: Request) {
    const user = (request as any).user;
    return user?.displayName || user?.username || user?.email || (user?.id ? `#${user.id}` : null);
  }

  @Get('overview')
  overview(@Query('hours') hours?: string) {
    return this.moderation.overview(hours);
  }

  @Get('ip-activity')
  ipActivity(@Query('hours') hours?: string, @Query('limit') limit?: string) {
    return this.moderation.ipActivity(hours, limit);
  }

  @Get('recent-votes')
  async recentVotes(@Query('limit') limit?: string) {
    return serialize(await this.moderation.recentVotes(limit));
  }

  @Get('blocks')
  async blocks() {
    return serialize(await this.moderation.blocks());
  }

  @Post('block-ip')
  blockIp(@Body() body: any, @Req() request: Request) {
    return this.moderation.blockIp(body?.ipHash, body?.reason, this.actorFrom(request));
  }

  @Delete('block-ip/:ipHash')
  unblockIp(@Param('ipHash') ipHash: string) {
    return this.moderation.unblockIp(ipHash);
  }

  @Post('block-user')
  blockUser(@Body() body: any, @Req() request: Request) {
    return this.moderation.blockUser(
      body?.userId,
      body?.reason,
      this.actorFrom(request),
      body?.durationHours,
    );
  }

  @Delete('block-user/:userId')
  unblockUser(@Param('userId') userId: string) {
    return this.moderation.unblockUser(userId);
  }

  @Get('alerts')
  async alerts(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('status') status?: string,
    @Query('type') type?: string,
  ) {
    return serialize(
      await this.moderation.listAlertsPaginated({ limitValue: limit, pageValue: page, status, type }),
    );
  }

  @Post('alerts/:id/dismiss')
  dismissAlert(@Param('id') id: string) {
    return this.moderation.dismissAlert(id);
  }

  @Get('dictionary')
  dictionaryView() {
    return this.dictionary.getAdminView();
  }

  @Put('dictionary')
  updateDictionary(@Body() body: UpdateModerationDictionaryDto) {
    return this.dictionary.updateConfig(body);
  }

  @Post('dictionary/test')
  testDictionary(@Body() body: TestModerationDictionaryDto) {
    return this.dictionary.testPhrase(body?.text);
  }

  @Get('comments')
  async comments(
    @Query('status') status?: string,
    @Query('pollId') pollId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return serialize(
      await this.moderation.listModerationComments({
        status,
        pollId,
        pageValue: page,
        limitValue: limit,
      }),
    );
  }

  @Get('comments-summary')
  async commentsSummary() {
    return serialize(await this.moderation.commentsSummary());
  }

  @Put('comments-mode-all')
  setAllPollsCommentsMode(@Body() body: { mode?: string }) {
    return this.moderation.setAllPollsCommentsMode(body?.mode);
  }

  @Post('comments/hide-all')
  hideAllComments(@Req() request: Request) {
    return this.moderation.hideAllComments(this.actorFrom(request));
  }

  @Put('polls/:id/comments-mode')
  setPollCommentsMode(@Param('id') id: string, @Body() body: { mode?: string }) {
    return this.moderation.setPollCommentsMode(id, body?.mode);
  }

  @Post('polls/:id/comments/hide-all')
  hideAllPollComments(@Param('id') id: string, @Req() request: Request) {
    return this.moderation.hideAllPollComments(id, this.actorFrom(request));
  }

  @Post('comments/bulk')
  bulkModerateComments(
    @Body() body: { ids?: string[]; action?: string },
    @Req() request: Request,
  ) {
    return this.moderation.bulkModerateComments(body?.ids, body?.action, this.actorFrom(request));
  }

  @Post('comments/:id/approve')
  approveComment(@Param('id') id: string, @Req() request: Request) {
    return this.moderation.approveComment(id, this.actorFrom(request));
  }

  @Post('comments/:id/reject')
  rejectComment(@Param('id') id: string, @Req() request: Request) {
    return this.moderation.rejectComment(id, this.actorFrom(request));
  }

  @Delete('comments/:id')
  deleteComment(@Param('id') id: string) {
    return this.moderation.deleteModeratedComment(id);
  }
}
