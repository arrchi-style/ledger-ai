import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { GoogleLoginDto } from './dto/google-login.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import type { JwtPayload } from './jwt-auth.guard';
import { Public } from './public.decorator';

/**
 * Sign-in endpoints are the brute-force target: 10 attempts per minute per IP on top of the
 * global limit, and scrypt makes each attempt cost ~300 ms of CPU anyway.
 */
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** What the sign-in page should offer. Public, and nothing in it is secret. */
  @Public()
  @Get('config')
  config() {
    return this.auth.config();
  }

  @Public()
  @Post('register')
  @Throttle(AUTH_LIMIT)
  register(@Body() { email, password }: RegisterDto) {
    return this.auth.register(email, password);
  }

  @Public()
  @Post('login')
  @Throttle(AUTH_LIMIT)
  @HttpCode(HttpStatus.OK) // login creates no resource → 200, not 201
  login(@Body() { email, password }: LoginDto) {
    return this.auth.login(email, password);
  }

  @Public()
  @Post('google')
  @Throttle(AUTH_LIMIT)
  @HttpCode(HttpStatus.OK)
  google(@Body() { credential }: GoogleLoginDto) {
    return this.auth.loginWithGoogle(credential);
  }

  @Public()
  @Post('demo')
  @HttpCode(HttpStatus.OK)
  demo() {
    return this.auth.loginDemo();
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return user;
  }

  /**
   * Saves the language picked in the web app, so a sign-in on another device opens in it (the
   * next token carries it). Not for the demo: the guard keeps it read-only.
   */
  @ApiBearerAuth()
  @Patch('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateMe(
    @CurrentUser() user: JwtPayload,
    @Body() { locale }: UpdateMeDto,
  ): Promise<void> {
    await this.auth.setLocale(user.sub, locale);
  }
}
