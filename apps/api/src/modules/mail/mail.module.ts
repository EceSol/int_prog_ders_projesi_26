import { Global, Module } from '@nestjs/common';
import { MailHooks } from './mail.hooks.js';
import { MailProcessor } from './mail.processor.js';
import { MailService } from './mail.service.js';
import { MailTransport, SmtpTransport } from './mail.transport.js';

@Global()
@Module({
  providers: [MailService, MailProcessor, MailHooks, { provide: MailTransport, useClass: SmtpTransport }],
  exports: [MailService, MailProcessor, MailHooks],
})
export class MailModule {}
