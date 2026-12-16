import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtPayload } from './jwt-auth.guard';
import { LoginDto } from './dto/login.dto';

/**
 * Demo auth: one user from env (dev defaults). In production you would have:
 * users in the DB, a bcrypt/argon2 password hash, a refresh token (httpOnly cookie, rotation).
 */
@Injectable()
export class AuthService {
  private readonly demoUser = {
    id: 'demo-user',
    email: process.env.DEMO_USER_EMAIL ?? 'demo@ledger.local',
    password: process.env.DEMO_USER_PASSWORD ?? 'demo-password',
  };

  constructor(private readonly jwt: JwtService) {}

  async login({ email, password }: LoginDto): Promise<{ accessToken: string }> {
    const user = this.demoUser;
    // The same message for "no such user" and "wrong password": do not reveal which emails exist
    if (email !== user.email || password !== user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const payload: JwtPayload = { sub: user.id, email: user.email };
    return { accessToken: await this.jwt.signAsync(payload) };
  }
}
