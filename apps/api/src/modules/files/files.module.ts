import { Global, Module } from '@nestjs/common';
import { ClamAvScanner, FileScanner } from './file-scanner.js';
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
    { provide: FileStorage, useClass: LocalFileStorage },
    { provide: FileScanner, useClass: ClamAvScanner },
  ],
  exports: [FilesService, FilesProcessor],
})
export class FilesModule {}
