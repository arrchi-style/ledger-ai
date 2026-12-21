import { Module } from '@nestjs/common';
import { ConsoleEmailSender } from './console-email-sender';
import { EmailSender } from './email-sender';
import {
  EMAIL_OPTIONS,
  emailOptionsFromEnv,
  type EmailOptions,
} from './email.options';
import { ResendEmailSender } from './resend-email-sender';

/** Picks the implementation; the options were validated when they were read. */
export function createEmailSender(options: EmailOptions): EmailSender {
  switch (options.provider) {
    case 'resend':
      // Both are checked in emailOptionsFromEnv for this provider.
      return new ResendEmailSender(
        options.resendApiKey as string,
        options.from as string,
      );
    case 'console':
      return new ConsoleEmailSender();
  }
}

@Module({
  providers: [
    { provide: EMAIL_OPTIONS, useFactory: () => emailOptionsFromEnv() },
    {
      provide: EmailSender,
      inject: [EMAIL_OPTIONS],
      useFactory: createEmailSender,
    },
  ],
  exports: [EmailSender, EMAIL_OPTIONS],
})
export class EmailModule {}
