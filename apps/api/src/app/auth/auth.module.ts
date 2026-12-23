import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { EmailModule } from '../email/email.module';
import { UsersModule } from '../users/users.module';
import {
  AUTH_OPTIONS,
  authOptionsFromEnv,
  type AuthOptions,
} from './auth.options';
import {
  CAPTCHA_OPTIONS,
  captchaOptionsFromEnv,
} from './captcha/captcha.options';
import { CAPTCHA_FETCH, CaptchaService } from './captcha/captcha.service';
import { OAuthController } from './oauth/oauth.controller';
import { OAuthProviders } from './oauth/oauth-providers';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PrismaSessionsRepository } from './sessions/prisma-sessions.repository';
import { SessionsRepository } from './sessions/sessions.repository';
import { SessionsService } from './sessions/sessions.service';

const DEV_SECRET = 'dev-only-secret-change-me';

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  // In production a missing secret would mean tokens anyone can forge: refuse to start.
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  return secret ?? DEV_SECRET;
}

@Module({
  imports: [
    UsersModule,
    EmailModule,
    JwtModule.register({
      // Symmetric HS256: the same secret signs and verifies.
      secret: jwtSecret(),
      signOptions: { expiresIn: '15m' }, // short-lived access token
    }),
    // A generous global limit per IP, in each instance's memory (no database write per request).
    // The strict ones (sign-in, imports) are shared: @RateLimit, counted in Postgres.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    RateLimitModule,
  ],
  controllers: [AuthController, OAuthController],
  providers: [
    AuthService,
    SessionsService,
    { provide: SessionsRepository, useClass: PrismaSessionsRepository },
    {
      provide: AUTH_OPTIONS,
      useFactory: () => authOptionsFromEnv(jwtSecret()),
    },
    CaptchaService,
    { provide: CAPTCHA_OPTIONS, useFactory: () => captchaOptionsFromEnv() },
    { provide: CAPTCHA_FETCH, useValue: fetch },
    {
      provide: OAuthProviders,
      inject: [AUTH_OPTIONS],
      useFactory: (options: AuthOptions) => OAuthProviders.fromOptions(options),
    },
    // Global guards with DI (unlike app.useGlobalGuards). Rate limit first, then the JWT.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AuthModule {}
