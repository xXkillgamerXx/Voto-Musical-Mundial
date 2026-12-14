import { Body, Controller, Get, Headers, NotFoundException, Param, Post } from '@nestjs/common';
import { ChartsService } from './charts.service';

@Controller('charts')
export class ChartsController {
  constructor(private readonly charts: ChartsService) {}

  @Get('data')
  getSiteData() {
    return this.charts.getSiteData();
  }

  @Get('board/:key')
  getBoard(@Param('key') key: string) {
    const name = String(key || '').trim().toLowerCase();
    const allowed = new Set(['daily', 'listeners', 'latest', 'trending', 'insights', 'radio']);
    if (!allowed.has(name)) throw new NotFoundException('Chart not found.');
    return this.charts.getBoard(name);
  }

  @Get('spotify/countries')
  getCountries() {
    return this.charts.getCountriesMeta();
  }

  @Get('spotify/:code')
  getCountry(@Param('code') code: string) {
    const raw = String(code || '').replace(/-daily$/i, '');
    return this.charts.getCountryDaily(raw);
  }

  @Post('ingest')
  ingest(
    @Headers('x-charts-ingest-secret') secret: string,
    @Body()
    body: {
      packs?: Array<Record<string, unknown>>;
      data?: Record<string, unknown>;
      countries?: Array<Record<string, unknown>>;
      secret?: string;
    },
  ) {
    this.charts.assertIngestSecret(secret || body?.secret);
    return this.charts.ingestBundle(body as any);
  }
}
