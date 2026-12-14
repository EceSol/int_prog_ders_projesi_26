import { Module } from '@nestjs/common';
import { CreativeInputsController, MyCreativeInputsController } from './creative-inputs.controller.js';
import { CreativeInputsService } from './creative-inputs.service.js';
import { TeamWorkspaceService } from './team-workspace.service.js';
import { MyTeamController, TeamsController } from './teams.controller.js';
import { TeamsService } from './teams.service.js';

/** Yaratıcı girdi ve takım oluşturma (yönerge §09 ve §10). */
@Module({
  controllers: [CreativeInputsController, MyCreativeInputsController, TeamsController, MyTeamController],
  providers: [CreativeInputsService, TeamsService, TeamWorkspaceService],
})
export class TeamsModule {}
