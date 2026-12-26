import {
  EVENT_ROLES,
  inventoryResourceSchema,
  mealSchema,
  organizerTaskSchema,
  resourceAllocationSchema,
} from '@gamejam/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { ResourcesService } from './resources.service.js';

class ResourceDto extends createZodDto(inventoryResourceSchema) {}
class AllocationDto extends createZodDto(resourceAllocationSchema) {}
class MealDto extends createZodDto(mealSchema) {}
class OrganizerTaskDto extends createZodDto(organizerTaskSchema) {}

@ApiTags('Kaynaklar ve görev dağılımı')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId')
@EventAccess('organizer')
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get('resources')
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentEvent() event: EventContext) {
    return this.resources.list(event.id);
  }

  @Get('my/team/resources')
  @EventAccess('participant')
  @Header('Cache-Control', 'private, no-store')
  teamResources(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.resources.teamAllocations(event.id, actor.userId);
  }

  @Get('meals')
  @EventAccess(...EVENT_ROLES)
  @Header('Cache-Control', 'private, no-store')
  mealSchedule(@CurrentEvent() event: EventContext) {
    return this.resources.mealSchedule(event.id);
  }

  @Post('resources')
  createResource(@CurrentEvent() event: EventContext, @Body() body: ResourceDto) {
    return this.resources.saveResource(event.id, body);
  }

  @Patch('resources/:id')
  updateResource(
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResourceDto,
  ) {
    return this.resources.saveResource(event.id, body, id);
  }

  @Delete('resources/:id')
  @HttpCode(204)
  deleteResource(@CurrentEvent() event: EventContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.deleteResource(event.id, id);
  }

  @Post('resource-allocations')
  createAllocation(@CurrentEvent() event: EventContext, @Body() body: AllocationDto) {
    return this.resources.saveAllocation(event.id, body);
  }

  @Patch('resource-allocations/:id')
  updateAllocation(
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AllocationDto,
  ) {
    return this.resources.saveAllocation(event.id, body, id);
  }

  @Post('resource-allocations/:id/return')
  @HttpCode(204)
  returnAllocation(@CurrentEvent() event: EventContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.returnAllocation(event.id, id);
  }

  @Post('meals')
  createMeal(@CurrentEvent() event: EventContext, @Body() body: MealDto) {
    return this.resources.saveMeal(event.id, body);
  }

  @Patch('meals/:id')
  updateMeal(
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MealDto,
  ) {
    return this.resources.saveMeal(event.id, body, id);
  }

  @Delete('meals/:id')
  @HttpCode(204)
  deleteMeal(@CurrentEvent() event: EventContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.deleteMeal(event.id, id);
  }

  @Get('organizer-tasks')
  @Header('Cache-Control', 'private, no-store')
  tasks(@CurrentEvent() event: EventContext) {
    return this.resources.tasks(event.id);
  }

  @Post('organizer-tasks')
  createTask(@CurrentEvent() event: EventContext, @Body() body: OrganizerTaskDto) {
    return this.resources.saveTask(event.id, body);
  }

  @Patch('organizer-tasks/:id')
  updateTask(
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: OrganizerTaskDto,
  ) {
    return this.resources.saveTask(event.id, body, id);
  }

  @Delete('organizer-tasks/:id')
  @HttpCode(204)
  deleteTask(@CurrentEvent() event: EventContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.deleteTask(event.id, id);
  }
}
