import { Global, Module } from '@nestjs/common';
import { MailProcessor } from './mail.processor.js';
import { MailService } from './mail.service.js';
import { MailTransport, SmtpTransport } from './mail.transport.js';

@Global()
@Module({
  providers: [MailService, MailProcessor, { provide: MailTransport, useClass: SmtpTransport }],
  exports: [MailService, MailProcessor],
})
export class MailModule {}
