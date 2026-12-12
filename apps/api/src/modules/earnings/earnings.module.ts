import { Module } from '@nestjs/common';
import { EarningsController } from './earnings.controller.js';
import { EarningsService } from './earnings.service.js';

/** Eğitmen hakedişi ve tarifeler (yönerge §07). */
@Module({ controllers: [EarningsController], providers: [EarningsService], exports: [EarningsService] })
export class EarningsModule {}
