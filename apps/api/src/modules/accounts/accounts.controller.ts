import {
  createUserSchema,
  pageQuerySchema,
  requestPasswordResetSchema,
  setPasswordWithTokenSchema,
  setUserActiveSchema,
  updateProfileSchema,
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
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  type Actor,
  AdminOnly,
  ApplicantAccess,
  CurrentActor,
  Public,
  SignedIn,
} from '../../common/access/access.js';
import { AccountsService } from './accounts.service.js';

class UpdateProfileDto extends createZodDto(updateProfileSchema) {}
class CreateUserDto extends createZodDto(createUserSchema) {}
class SetUserActiveDto extends createZodDto(setUserActiveSchema) {}
class RequestPasswordResetDto extends createZodDto(requestPasswordResetSchema) {}
class SetPasswordWithTokenDto extends createZodDto(setPasswordWithTokenSchema) {}
class ListUsersQueryDto extends createZodDto(
  pageQuerySchema.extend({ search: z.string().trim().min(2).max(100).optional() }),
) {}

/** Hesap bağlantıları: IP başına dakikada en çok 5 istek. */
const StrictLimit = () => Throttle({ default: { limit: 5, ttl: 60_000 } });

@ApiTags('Hesap')
@Controller()
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('me')
  @ApplicantAccess()
  getMe(@CurrentActor() actor: Actor) {
    return this.accounts.getMe(actor);
  }

  @Patch('me')
  @SignedIn()
  @HttpCode(204)
  updateProfile(@CurrentActor() actor: Actor, @Body() body: UpdateProfileDto) {
    return this.accounts.updateProfile(actor, body);
  }

  @Post('account/activate')
  @Public()
  @StrictLimit()
  @HttpCode(204)
  activate(@Body() body: SetPasswordWithTokenDto, @Req() request: Request) {
    return this.accounts.activate(body.token, body.password, String(request.id));
  }

  @Post('account/password-reset')
  @Public()
  @StrictLimit()
  @HttpCode(202)
  requestPasswordReset(@Body() body: RequestPasswordResetDto) {
    return this.accounts.requestPasswordReset(body.email);
  }

  @Post('account/password-reset/confirm')
  @Public()
  @StrictLimit()
  @HttpCode(204)
  resetPassword(@Body() body: SetPasswordWithTokenDto, @Req() request: Request) {
    return this.accounts.resetPassword(body.token, body.password, String(request.id));
  }

  @Get('admin/users')
  @AdminOnly()
  listUsers(@Query() query: ListUsersQueryDto) {
    return this.accounts.listUsers(query);
  }

  @Post('admin/users')
  @AdminOnly()
  createUser(@CurrentActor() actor: Actor, @Body() body: CreateUserDto) {
    return this.accounts.createUser(actor, body);
  }

  @Post('admin/users/:userId/activation')
  @AdminOnly()
  @HttpCode(202)
  resendActivation(@CurrentActor() actor: Actor, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.accounts.resendActivation(actor, userId);
  }

  @Patch('admin/users/:userId/active')
  @AdminOnly()
  @HttpCode(204)
  setActive(
    @CurrentActor() actor: Actor,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: SetUserActiveDto,
  ) {
    return this.accounts.setActive(actor, userId, body.active, body.reason);
  }
}
