import { Module } from '@nestjs/common';
import { AwardsController, AwardsPublicController } from './awards.controller.js';
import { AwardsService } from './awards.service.js';
import { JuryAssignmentsController } from './jury-assignments.controller.js';
import { JuryAssignmentsService } from './jury-assignments.service.js';
import { JuryCriteriaController } from './jury-criteria.controller.js';
import { JuryCriteriaService } from './jury-criteria.service.js';
import { JuryEvaluationsController } from './jury-evaluations.controller.js';
import { JuryEvaluationsService } from './jury-evaluations.service.js';
import { JuryStandingService } from './jury-standing.service.js';
import { VotingController } from './voting.controller.js';
import { VotingService } from './voting.service.js';

@Module({
  controllers: [
    JuryCriteriaController,
    JuryAssignmentsController,
    JuryEvaluationsController,
    AwardsController,
    AwardsPublicController,
    VotingController,
  ],
  providers: [
    JuryCriteriaService,
    JuryAssignmentsService,
    JuryEvaluationsService,
    JuryStandingService,
    AwardsService,
    VotingService,
  ],
})
export class JuryModule {}
