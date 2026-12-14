import { Controller, Get, Param, ParseUUIDPipe, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { Public } from '../../common/access/access.js';
import { AppError } from '../../common/errors/app-error.js';
import { applyGameHeaders } from './game-headers.js';
import { parsePlayPath } from './game-paths.js';
import { GamePlayService } from './game-play.service.js';

/**
 * HTML5 oyun dosyaları: GET /api/oyunlar/<sürüm>/<yol>. Web uygulaması aynı yolu /oyunlar/... olarak dışarı açar.
 *
 * Neden API'de, web'de değil: dosyalar API'nin depolama alanında ve yayın durumu veritabanında; yol → dosya
 * eşlemesi ve yetki kararı tek yerde, başlıkları da tek yerde (ara katman) verilir. Web uygulaması yalnızca iletir
 * (next.config rewrite) ve bu yola kendi CSP'sini eklemez (proxy.ts dışlar); oyunun başlığı değişmeden tarayıcıya gider.
 *
 * Sunucuda hiçbir şey ÇALIŞTIRILMAZ: dosya olduğu gibi, uzantıdan çıkan içerik türüyle gönderilir.
 * Hız sınırı bu yolda kapalıdır: bir oyun yüzlerce küçük dosya isteyebilir, ayrıca dosyalar herkese açıktır.
 */
@ApiTags('Oyun oynatma')
@Controller('oyunlar')
@SkipThrottle()
export class GamePlayController {
  constructor(private readonly play: GamePlayService) {}

  /**
   * Oyunun kökü giriş sayfasına yönlendirilir. Hedef göreli yazılır: aynı kod /api/oyunlar (doğrudan) ve /oyunlar
   * (web üzerinden) önekleriyle çalışır. Eğik çizgiyle biten adrese yönlendirmek web tarafında döngü kurardı
   * (Next.js sondaki eğik çizgiyi kaldırır), bu yüzden hedef her zaman bir dosya adıdır.
   */
  @Get(':versionId')
  @Public()
  index(
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    applyGameHeaders(response);
    response.redirect(308, request.path.endsWith('/') ? 'index.html' : `${versionId}/index.html`);
  }

  @Get(':versionId/*path')
  @Public()
  file(
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Param('path') path: string | string[],
    @Res() response: Response,
  ) {
    return this.send(versionId, path, response);
  }

  private async send(versionId: string, rawPath: string | string[] | undefined, response: Response) {
    applyGameHeaders(response);
    const path = parsePlayPath(rawPath);
    if (!path) throw new AppError('VALIDATION_FAILED', 'Geçersiz dosya yolu.');
    const file = await this.play.open(versionId, path);
    response.status(200);
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Length', String(file.size));
    // Sürümler değişmez ama yayından kaldırma kısa sürede etkili olmalı: kısa süreli önbellek.
    response.setHeader('Cache-Control', 'public, max-age=120');
    try {
      await pipeline(file.stream, response);
    } catch (error) {
      // Başlıklar gittiyse yanıt yarıda kesilir; gitmediyse hata süzgeci 500 verir.
      if (response.headersSent) response.destroy();
      else throw error;
    }
  }
}
