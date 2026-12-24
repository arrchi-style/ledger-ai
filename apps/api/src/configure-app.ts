import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { apiErrorBody } from '@ledger-ai/shared/models';

export const GLOBAL_PREFIX = 'api';

/** Each failed field as a path (`amount.currency`), with the rules it broke. */
function flatten(
  errors: readonly ValidationError[],
  parent = '',
): { field: string; messages: string[] }[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints
      ? [{ field, messages: Object.values(e.constraints) }]
      : [];
    return [...own, ...flatten(e.children ?? [], field)];
  });
}

/**
 * A 400 with the `invalid-request` code and the fields that failed, for the client to write in
 * its language; the English rules stay in `message` for logs and curl.
 */
export function validationError(
  errors: readonly ValidationError[],
): BadRequestException {
  const failed = flatten(errors);
  const fields = [...new Set(failed.map((f) => f.field))];
  const message = failed.flatMap((f) => f.messages).join('. ');
  return new BadRequestException(
    apiErrorBody(400, 'invalid-request', message || 'Invalid request', {
      fields,
    }),
  );
}

/** The DTO rules for every request; the HTTP tests build their apps with the same pipe. */
export function validationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true, // strip properties without decorators
    forbidNonWhitelisted: true, // ...or rather reject them with 400
    transform: true, // plain JSON -> DTO class instance, '2' -> 2 via @Type
    exceptionFactory: (errors) => validationError(errors),
  });
}

/** What the local server and the Vercel function share: prefix, validation, the proxy. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.useGlobalPipes(validationPipe());
  // Behind Vercel's proxy the socket address is the proxy's: take the client's IP from the first
  // X-Forwarded-For hop, so the rate limit counts per visitor, not for everyone at once.
  (app as NestExpressApplication).set('trust proxy', 1);
}
