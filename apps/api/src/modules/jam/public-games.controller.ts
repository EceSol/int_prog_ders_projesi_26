import { slugSchema } from '@gamejam/shared';
import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { PublicGamesService } from './public-games.service.js';

/** Herkese açık oyun sayfaları: yalnızca organizatörün yayımladığı oyunlar. */
@ApiTags('Oyunlar')
@Controller('public/events/:slug/games')
export class PublicGamesController {
  constructor(private readonly games: PublicGamesService) {}

  @Get()
  @Public()
  list(@Param('slug') slug: string) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.games.list(slug);
  }

  @Get(':gameSlug')
  @Public()
  get(@Param('slug') slug: string, @Param('gameSlug') gameSlug: string) {
    if (!slugSchema.safeParse(slug).success || !slugSchema.safeParse(gameSlug).success) {
      throw notFound('Oyun');
    }
    return this.games.get(slug, gameSlug);
  }
}
