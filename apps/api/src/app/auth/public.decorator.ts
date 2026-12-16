import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Marks a route (or a controller) as not requiring a JWT. Read by JwtAuthGuard via Reflector. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
