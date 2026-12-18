import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { JwtPayload } from './jwt-auth.guard';

/**
 * The signed-in user, as JwtAuthGuard put it on the request. The owner id always comes from
 * the verified token, never from the URL or the body: a client cannot ask for someone else's rows.
 */
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): JwtPayload =>
    context.switchToHttp().getRequest<Request & { user: JwtPayload }>().user,
);
