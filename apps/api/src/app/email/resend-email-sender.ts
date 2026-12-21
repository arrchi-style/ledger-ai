import { Resend } from 'resend';
import { EmailSender, type EmailMessage } from './email-sender';

/**
 * Delivers through Resend. Until a domain is verified there, only `onboarding@resend.dev` can
 * send, and only to the Resend account's own address; a verified domain is a MAIL_FROM change.
 */
export class ResendEmailSender extends EmailSender {
  private readonly resend: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    super();
    this.resend = new Resend(apiKey);
  }

  async send({ to, subject, text, html }: EmailMessage): Promise<void> {
    const { error } = await this.resend.emails.send({
      from: this.from,
      to,
      subject,
      text,
      html,
    });
    // The SDK returns errors instead of throwing: a mail that was not sent must not look sent.
    if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
  }
}
