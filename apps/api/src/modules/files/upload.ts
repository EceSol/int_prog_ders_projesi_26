import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { FILE_RULES, type UploadPurpose } from './file-rules.js';

/**
 * Tek dosyalık multipart yükleme ucu. Boyut sınırı akış sırasında uygulanır: sınırı aşan dosya
 * belleğe tamamen alınmadan kesilir (413). Gövdede "file" dışında alan kabul edilmez.
 */
export const FileUpload = (purpose: UploadPurpose) =>
  applyDecorators(
    UseInterceptors(
      // Depolama verilmediği için multer dosyayı bellekte tutar; diske FilesService denetimden sonra yazar.
      FileInterceptor('file', {
        defParamCharset: 'utf8', // "Öğrenci.pdf" bozulmadan gelir.
        limits: { fileSize: FILE_RULES[purpose].maxBytes, files: 1, fields: 0, parts: 1 },
      }),
    ),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: ['file'],
        properties: { file: { type: 'string', format: 'binary' } },
      },
    }),
  );
