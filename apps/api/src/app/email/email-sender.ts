export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/**
 * Sends one email. Abstract so the auth code never knows which provider delivers it: console
 * in development, Resend in production, and another provider is one more class.
 */
export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}
