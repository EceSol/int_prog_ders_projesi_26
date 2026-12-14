import { Module } from '@nestjs/common';
import { AssignmentsController } from './assignments.controller.js';
import { AssignmentsService } from './assignments.service.js';
import { CriteriaController } from './criteria.controller.js';
import { CriteriaService } from './criteria.service.js';
import { EvaluationsService } from './evaluations.service.js';
import { GithubClient } from './github.client.js';
import { GithubProfilesService } from './github-profiles.service.js';
import { SelectionListsController } from './selection-lists.controller.js';
import { SelectionListsService } from './selection-lists.service.js';

@Module({
  controllers: [CriteriaController, AssignmentsController, SelectionListsController],
  providers: [
    CriteriaService,
    AssignmentsService,
    EvaluationsService,
    SelectionListsService,
    GithubClient,
    GithubProfilesService,
  ],
})
export class SelectionModule {}
