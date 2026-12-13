import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';

export class UpsertNewsPostDto {
  @IsString()
  @Length(3, 220)
  title: string;

  @IsOptional()
  @IsString()
  @Length(1, 180)
  slug?: string;

  @IsOptional()
  @IsString()
  excerpt?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  coverUrl?: string;

  @IsOptional()
  @IsString()
  coverCaption?: string;

  @IsOptional()
  @IsString()
  coverAlt?: string;

  @IsOptional()
  @IsIn(['draft', 'publish', 'scheduled', 'trash', 'hidden'])
  status?: 'draft' | 'publish' | 'scheduled' | 'trash' | 'hidden';

  @IsOptional()
  @IsIn(['open', 'moderated', 'disabled'])
  commentsMode?: 'open' | 'moderated' | 'disabled';

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  authorName?: string;

  @IsOptional()
  @IsIn(['es', 'en'])
  locale?: 'es' | 'en';

  @IsOptional()
  @IsString()
  authorUserId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  wpAuthorId?: number;

  @IsOptional()
  @IsDateString()
  publishedAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsArray()
  attachments?: Array<{ url?: string; type?: string; name?: string }>;

  @IsOptional()
  @IsArray()
  sources?: Array<{ label?: string; url?: string }>;

  @IsOptional()
  @IsString()
  altSlug?: string;

  @IsOptional()
  @IsString()
  altPostId?: string;
}

export class NewsCommentGifDto {
  @IsString()
  @Length(8, 500)
  url: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  title?: string;
}

export class CreateNewsCommentDto {
  @IsOptional()
  @IsString()
  @Length(0, 800)
  text?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => NewsCommentGifDto)
  gif?: NewsCommentGifDto;
}

export class UpsertNewsCategoryDto {
  @IsString()
  @Length(2, 80)
  name: string;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  slug?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  nav?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  order?: number;
}
