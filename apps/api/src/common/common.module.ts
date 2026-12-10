import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service.js';
import { QueueService } from './queue/queue.service.js';

@Global()
@Module({ providers: [AuditService, QueueService], exports: [AuditService, QueueService] })
export class CommonModule {}
