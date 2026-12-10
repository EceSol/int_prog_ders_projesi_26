import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../db/client.js';
import { AUTH, createAuth } from './auth.js';
import { SessionService } from './session.service.js';
import { TokensService } from './tokens.service.js';

@Global()
@Module({
  providers: [
    TokensService,
    SessionService,
    {
      provide: AUTH,
      inject: [ENV, DB, TokensService],
      useFactory: (env: Env, db: Db, tokens: TokensService) => createAuth({ env, db, tokens }),
    },
  ],
  exports: [AUTH, SessionService, TokensService],
})
export class AuthModule {}
