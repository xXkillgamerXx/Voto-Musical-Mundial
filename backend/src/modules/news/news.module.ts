import { Module } from '@nestjs/common';
import { MissionProgressModule } from '../missions/mission-progress.module';
import { NewsAdminController } from './news-admin.controller';
import { NewsController } from './news.controller';
import { NewsApiKeyGuard } from './news-api-key.guard';
import { NewsShareController } from './news-share.controller';
import { NewsSitemapController } from './news-sitemap.controller';
import { NewsFeedController } from './news-feed.controller';
import { NewsMysqlService } from './news-mysql';
import { NewsService } from './news.service';
import { NewsSitemapService } from './news-sitemap.service';

@Module({
  imports: [MissionProgressModule],
  controllers: [NewsController, NewsShareController, NewsSitemapController, NewsFeedController, NewsAdminController],
  providers: [NewsMysqlService, NewsService, NewsSitemapService, NewsApiKeyGuard],
  exports: [NewsService, NewsSitemapService],
})
export class NewsModule {}
