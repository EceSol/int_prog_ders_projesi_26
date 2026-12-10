import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { Public } from '../../common/access/access.js';
import { DB, type Db } from '../../db/client.js';

@ApiTags('Sağlık')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Süreç ayakta ve veritabanına ulaşabiliyor mu? Ulaşamıyorsa 500 döner. */
  @Get()
  @Public()
  async check() {
    await this.db.execute(sql`select 1`);
    return { status: 'ok' };
  }
}
