import { Module } from '@nestjs/common';
import { MediaController, PublicMediaController } from './media.controller.js';
import { MediaReadService } from './media-read.service.js';
import { MediaService } from './media.service.js';

@Module({
  controllers: [MediaController, PublicMediaController],
  providers: [MediaService, MediaReadService],
})
export class MediaModule {}
