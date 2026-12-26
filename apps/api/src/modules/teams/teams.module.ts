import { Module } from '@nestjs/common';
import { CreativeInputsController, MyCreativeInputsController } from './creative-inputs.controller.js';
import { CreativeInputsService } from './creative-inputs.service.js';
import { SupportTicketsService } from './support-tickets.service.js';
import { TeamWorkspaceService } from './team-workspace.service.js';
import { MyTeamController, TeamsController } from './teams.controller.js';
import { TeamsService } from './teams.service.js';
import { MyWorkspaceEntriesController, StaffWorkspaceController } from './workspace-entries.controller.js';
import { WorkspaceEntriesService } from './workspace-entries.service.js';

/** Yaratıcı girdi ve takım oluşturma (yönerge §09 ve §10). */
@Module({
  controllers: [
    CreativeInputsController,
    MyCreativeInputsController,
    TeamsController,
    MyTeamController,
    MyWorkspaceEntriesController,
    StaffWorkspaceController,
  ],
  providers: [
    CreativeInputsService,
    TeamsService,
    TeamWorkspaceService,
    WorkspaceEntriesService,
    SupportTicketsService,
  ],
})
export class TeamsModule {}
