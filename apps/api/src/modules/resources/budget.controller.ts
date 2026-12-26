import { budgetCategorySchema, budgetItemSchema } from '@gamejam/shared';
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
  StreamableFile,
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
import { BudgetService } from './budget.service.js';

class BudgetCategoryDto extends createZodDto(budgetCategorySchema) {}
class BudgetItemDto extends createZodDto(budgetItemSchema) {}

@ApiTags('Bütçe')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId')
@EventAccess('organizer')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get('budget')
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentEvent() event: EventContext) {
    return this.budget.list(event.id);
  }

  @Get('budget.csv')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async csv(@CurrentEvent() event: EventContext) {
    return new StreamableFile(Buffer.from(await this.budget.csv(event.id)), {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="maliyet-raporu.csv"',
    });
  }

  @Post('budget/categories')
  createCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: BudgetCategoryDto,
  ) {
    return this.budget.saveCategory(actor, event.id, body.name);
  }

  @Patch('budget/categories/:id')
  updateCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: BudgetCategoryDto,
  ) {
    return this.budget.saveCategory(actor, event.id, body.name, id);
  }

  @Delete('budget/categories/:id')
  @HttpCode(204)
  deleteCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.budget.deleteCategory(actor, event.id, id);
  }

  @Post('budget/items')
  createItem(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: BudgetItemDto) {
    return this.budget.saveItem(actor, event.id, body);
  }

  @Patch('budget/items/:id')
  updateItem(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: BudgetItemDto,
  ) {
    return this.budget.saveItem(actor, event.id, body, id);
  }

  @Delete('budget/items/:id')
  @HttpCode(204)
  deleteItem(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.budget.deleteItem(actor, event.id, id);
  }
}
