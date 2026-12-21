import { Logger } from '@nestjs/common';
import { EmailSender, type EmailMessage } from './email-sender';

/** Development: nothing is delivered, the text (with any link in it) goes to the API log. */
export class ConsoleEmailSender extends EmailSender {
  private readonly logger = new Logger('Email');

  async send({ to, subject, text }: EmailMessage): Promise<void> {
    this.logger.log(`To: ${to}\nSubject: ${subject}\n\n${text}`);
  }
}
