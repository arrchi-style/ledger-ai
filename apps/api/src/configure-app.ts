import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

export const GLOBAL_PREFIX = 'api';

/** What the local server and the Vercel function share: prefix, validation, the proxy. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip properties without decorators
      forbidNonWhitelisted: true, // ...or rather reject them with 400
      transform: true, // plain JSON -> DTO class instance, '2' -> 2 via @Type
    }),
  );
  // Behind Vercel's proxy the socket address is the proxy's: take the client's IP from the first
  // X-Forwarded-For hop, so the rate limit counts per visitor, not for everyone at once.
  (app as NestExpressApplication).set('trust proxy', 1);
}
