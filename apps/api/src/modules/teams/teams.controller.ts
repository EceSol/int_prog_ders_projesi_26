import {
  createGenerationSchema,
  moveTeamMemberSchema,
  updateTeamDutySchema,
  updateTeamSchema,
} from '@gamejam/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import type { UploadedFileData } from '../files/files.service.js';
import { FileUpload } from '../files/upload.js';
import { TeamWorkspaceService } from './team-workspace.service.js';
import { TeamsService } from './teams.service.js';

class CreateGenerationDto extends createZodDto(createGenerationSchema) {}
class MoveTeamMemberDto extends createZodDto(moveTeamMemberSchema) {}
class UpdateTeamDto extends createZodDto(updateTeamSchema) {}
class UpdateTeamDutyDto extends createZodDto(updateTeamDutySchema) {}

/** Organizatör: takım önizleme, onay, elle taşıma ve geçmiş. */
@ApiTags('Takımlar')
@Controller('events/:eventId/teams')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.teams.overview(event);
  }

  /** Önizleme üretir; yeniden oluşturmak da bu uçtur (önceki önizleme geçersiz olur, yenisi yeni tohumla gelir). */
  @Post('generations')
  @EventAccess('organizer')
  createPreview(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: CreateGenerationDto,
  ) {
    return this.teams.createPreview(actor, event, body);
  }

  @Post('generations/:generationId/approve')
  @HttpCode(200)
  @EventAccess('organizer')
  approve(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('generationId', ParseUUIDPipe) generationId: string,
  ) {
    return this.teams.approve(actor, event, generationId);
  }

  /** Katılımcıyı takımdan takıma taşır ya da takımı olmayan katılımcıyı takıma ekler. Gerekçe zorunlu. */
  @Post('members/move')
  @HttpCode(200)
  @EventAccess('organizer')
  move(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: MoveTeamMemberDto) {
    return this.teams.moveMember(actor, event, body);
  }
}

/** Katılımcı: yalnızca kendi takımının özel alanı. Takım kimliği adreste değil, kişinin üyeliğinden bulunur. */
@ApiTags('Takımlar')
@Controller('events/:eventId/my/team')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class MyTeamController {
  constructor(private readonly workspace: TeamWorkspaceService) {}

  @Get()
  @EventAccess('participant')
  get(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.workspace.get(actor, event);
  }

  @Patch()
  @EventAccess('participant')
  @HttpCode(204)
  update(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: UpdateTeamDto) {
    return this.workspace.updateProfile(actor, event, body);
  }

  @Patch('members/:participantId')
  @EventAccess('participant')
  @HttpCode(204)
  updateDuty(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Body() body: UpdateTeamDutyDto,
  ) {
    return this.workspace.updateDuty(actor, event, participantId, body);
  }

  /** Takım logosu (PNG, JPEG, WebP). Tarama bitene kadar gösterilmez. */
  @Post('logo')
  @EventAccess('participant')
  @FileUpload('team_logo')
  uploadLogo(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.workspace.uploadLogo(actor, event, upload);
  }
}
