import { castVoteSchema, slugSchema } from '@gamejam/shared';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createZodDto } from 'nestjs-zod';
import { type Actor, CurrentActor, SignedIn } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { VotingService } from './voting.service.js';

class CastVoteDto extends createZodDto(castVoteSchema) {}

/** Halk oylaması. Oy veren, giriş yapmış herhangi bir hesaptır; kimlik her oyda oturumdan alınır. */
@ApiTags('Halk oylaması')
@Controller('voting/:slug')
export class VotingController {
  constructor(private readonly voting: VotingService) {}

  @Get()
  @SignedIn()
  view(@CurrentActor() actor: Actor, @Param('slug') slug: string) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.voting.view(actor, slug);
  }

  /** Dakikada en fazla 20 deneme (IP başına): otomatik denemeler yavaşlar, gerçek bir kişi etkilenmez. */
  @Post('categories/:categoryId/vote')
  @SignedIn()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  vote(
    @CurrentActor() actor: Actor,
    @Param('slug') slug: string,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() body: CastVoteDto,
  ) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.voting.cast(actor, slug, categoryId, body);
  }
}
