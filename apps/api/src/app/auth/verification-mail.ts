import type { Locale } from '@ledger-ai/shared/models';
import type { EmailMessage } from '../email/email-sender';

/** A page of the web app: English at the root, Ukrainian under /uk/ (one bundle per language). */
export function appLink(appUrl: string, locale: Locale, path: string): string {
  return `${appUrl}${locale === 'uk' ? '/uk' : ''}${path}`;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] as string,
  );

interface Texts {
  readonly subject: string;
  readonly lead: string;
  readonly button: string;
  readonly footer: string;
}

function message(to: string, link: string, t: Texts): EmailMessage {
  const href = escapeHtml(link);
  return {
    to,
    subject: t.subject,
    text: `${t.lead}\n\n${link}\n\n${t.footer}`,
    html:
      `<p>${escapeHtml(t.lead)}</p>` +
      `<p><a href="${href}">${escapeHtml(t.button)}</a></p>` +
      `<p style="color:#666;font-size:13px">${escapeHtml(t.footer)}</p>`,
  };
}

const VERIFY: Record<Locale, Texts> = {
  en: {
    subject: 'Confirm your email for Ledger AI',
    lead: 'Open this link to confirm your email and finish creating your Ledger AI account. The link works for 24 hours.',
    button: 'Confirm email',
    footer:
      'If you did not sign up for Ledger AI, ignore this email: no account is created without the confirmation.',
  },
  uk: {
    subject: 'Підтвердіть email для Ledger AI',
    lead: 'Відкрийте це посилання, щоб підтвердити email і завершити створення акаунта Ledger AI. Посилання дійсне 24 години.',
    button: 'Підтвердити email',
    footer:
      'Якщо ви не реєструвалися в Ledger AI, просто проігноруйте цей лист: без підтвердження акаунт не створюється.',
  },
};

const ALREADY_REGISTERED: Record<Locale, Texts> = {
  en: {
    subject: 'You already have a Ledger AI account',
    lead: 'Someone tried to sign up for Ledger AI with this email, but it already has an account. Sign in instead:',
    button: 'Sign in',
    footer:
      'If it was not you, nothing changed: your password and data stay as they were.',
  },
  uk: {
    subject: 'У вас уже є акаунт Ledger AI',
    lead: 'Хтось спробував зареєструватися в Ledger AI з цим email, але акаунт з ним уже існує. Увійдіть натомість:',
    button: 'Увійти',
    footer:
      'Якщо це були не ви, нічого не змінилося: пароль і дані лишилися як були.',
  },
};

const RESET_PASSWORD: Record<Locale, Texts> = {
  en: {
    subject: 'Reset your Ledger AI password',
    lead: 'Open this link to set a new password for your Ledger AI account. The link works for 1 hour and only once.',
    button: 'Set a new password',
    footer:
      'If you did not ask for this, ignore this email: your password stays as it is.',
  },
  uk: {
    subject: 'Скидання пароля Ledger AI',
    lead: 'Відкрийте це посилання, щоб задати новий пароль для акаунта Ledger AI. Посилання дійсне 1 годину і лише один раз.',
    button: 'Задати новий пароль',
    footer:
      'Якщо ви цього не просили, просто проігноруйте лист: пароль лишиться як був.',
  },
};

export function verifyEmailMail(
  to: string,
  locale: Locale,
  appUrl: string,
  token: string,
): EmailMessage {
  // The token goes in the fragment: browsers never send it to a server or put it in logs.
  const link = appLink(appUrl, locale, `/verify-email#token=${token}`);
  return message(to, link, VERIFY[locale]);
}

export function alreadyRegisteredMail(
  to: string,
  locale: Locale,
  appUrl: string,
): EmailMessage {
  return message(
    to,
    appLink(appUrl, locale, '/login'),
    ALREADY_REGISTERED[locale],
  );
}

export function resetPasswordMail(
  to: string,
  locale: Locale,
  appUrl: string,
  token: string,
): EmailMessage {
  // In the fragment, as for confirmation: never sent to a server, never in a log.
  const link = appLink(appUrl, locale, `/reset-password#token=${token}`);
  return message(to, link, RESET_PASSWORD[locale]);
}
