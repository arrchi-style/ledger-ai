import { Logger } from '@nestjs/common';
import { ConsoleEmailSender } from './console-email-sender';
import { createEmailSender } from './email.module';
import { ResendEmailSender } from './resend-email-sender';

const send = vi.fn();
vi.mock('resend', () => ({
  Resend: vi.fn(function (this: { emails: unknown }) {
    this.emails = { send };
  }),
}));

const message = {
  to: 'me@example.com',
  subject: 'Confirm your email',
  text: 'Open http://localhost:4200/verify-email#token=abc',
  html: '<p>Open the link</p>',
};

afterEach(() => vi.clearAllMocks());

describe('ConsoleEmailSender', () => {
  it('logs the recipient, subject and text with its link instead of sending', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await new ConsoleEmailSender().send(message);

    const [line] = log.mock.calls[0] as [string];
    expect(line).toContain('To: me@example.com');
    expect(line).toContain('Subject: Confirm your email');
    expect(line).toContain('http://localhost:4200/verify-email#token=abc');
    log.mockRestore();
  });
});

describe('ResendEmailSender', () => {
  it('sends from the configured address', async () => {
    send.mockResolvedValue({ data: { id: 'email-1' }, error: null });

    await new ResendEmailSender('re_test', 'onboarding@resend.dev').send(
      message,
    );

    expect(send).toHaveBeenCalledWith({
      from: 'onboarding@resend.dev',
      ...message,
    });
  });

  it('throws when Resend reports an error, so a lost mail never looks sent', async () => {
    send.mockResolvedValue({
      data: null,
      error: { name: 'validation_error', message: 'domain not verified' },
    });

    await expect(
      new ResendEmailSender('re_test', 'noreply@unverified.example').send(
        message,
      ),
    ).rejects.toThrow('Resend: validation_error: domain not verified');
  });
});

describe('createEmailSender', () => {
  const base = { appUrl: 'http://localhost:4200' };

  it('picks the console sender', () => {
    expect(
      createEmailSender({
        ...base,
        provider: 'console',
        resendApiKey: null,
        from: null,
      }),
    ).toBeInstanceOf(ConsoleEmailSender);
  });

  it('picks Resend', () => {
    expect(
      createEmailSender({
        ...base,
        provider: 'resend',
        resendApiKey: 're_test',
        from: 'onboarding@resend.dev',
      }),
    ).toBeInstanceOf(ResendEmailSender);
  });
});
