import { Global, Module } from '@nestjs/common';
import { ClamAvScanner, FileScanner } from './file-scanner.js';
import { FileHooks } from './file-hooks.js';
import { FileStorage, LocalFileStorage } from './file-storage.js';
import { FilesController } from './files.controller.js';
import { FilesProcessor } from './files.processor.js';
import { FilesService } from './files.service.js';

/** Dosya yükleme, tarama ve yetkili indirme. Öteki modüller FilesService'i kullanır. */
@Global()
@Module({
  controllers: [FilesController],
  providers: [
    FilesService,
    FilesProcessor,
    FileHooks,
    { provide: FileStorage, useClass: LocalFileStorage },
    { provide: FileScanner, useClass: ClamAvScanner },
  ],
  exports: [FilesService, FilesProcessor, FileHooks, FileStorage],
})
export class FilesModule {}
