// The API as one Vercel function: the Nest app is built once per function instance and reused
// by every request it serves; no port, no Swagger (the docs are for local development).
import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app/app.module';
import { configureApp } from './configure-app';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<Handler> | undefined;

async function createHandler(): Promise<Handler> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

export async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  // A failed start (database down) is not cached: the next request tries again.
  ready ??= createHandler().catch((e: unknown) => {
    ready = undefined;
    throw e;
  });
  (await ready)(req, res);
}
