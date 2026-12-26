import { Module } from '@nestjs/common';
import { BudgetController } from './budget.controller.js';
import { BudgetService } from './budget.service.js';
import { ResourcesController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';

@Module({
  controllers: [BudgetController, ResourcesController],
  providers: [BudgetService, ResourcesService],
})
export class ResourcesModule {}
