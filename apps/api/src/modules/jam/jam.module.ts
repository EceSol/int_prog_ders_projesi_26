import { Module } from '@nestjs/common';
import { GameBuildService } from './game-build.service.js';
import { GamePlayController } from './game-play.controller.js';
import { GamePlayService } from './game-play.service.js';
import { GamesReadService } from './games-read.service.js';
import { GamesController } from './games.controller.js';
import { GamesService } from './games.service.js';
import { JamController } from './jam.controller.js';
import { JamService } from './jam.service.js';
import { PublicGamesController } from './public-games.controller.js';
import { PublicGamesService } from './public-games.service.js';

/**
 * Jam takvimi, oyun kaydı, sürüm teslimi, yayın ve tarayıcıda oynatma. Worker'da da yüklenir: zip'i açan iş ve
 * dosya tarama kancası (GameBuildService) buradan çalışır.
 */
@Module({
  controllers: [JamController, GamesController, PublicGamesController, GamePlayController],
  providers: [
    JamService,
    GamesService,
    GamesReadService,
    GameBuildService,
    PublicGamesService,
    GamePlayService,
  ],
  exports: [GameBuildService],
})
export class JamModule {}
