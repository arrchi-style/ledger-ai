import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { SessionsRepository } from './sessions.repository';

/** A device unused this long signs in again; each refresh moves the deadline forward. */
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * How long the token before the last rotation still works. Two tabs (or a retried request)
 * refreshing with the same cookie at once is normal; a reuse later than this is a stolen copy.
 */
export const ROTATION_GRACE_MS = 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Refreshed {
  readonly userId: string;
  /** The rotated token for the cookie; null inside the grace, where the cookie is already new. */
  readonly token: string | null;
}

const hash = (secret: string) =>
  createHash('sha256').update(secret).digest('base64url');

function sameHash(a: string | null, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Refresh tokens: `<session id>.<random secret>`, the secret stored only as a hash. One per
 * signed-in device, so signing out ends that device only.
 */
@Injectable()
export class SessionsService {
  constructor(private readonly sessions: SessionsRepository) {}

  async start(userId: string, now = new Date()): Promise<string> {
    await this.sessions.deleteExpired(userId, now);
    const secret = newSecret();
    const { id } = await this.sessions.create({
      userId,
      tokenHash: hash(secret),
      expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
    });
    return `${id}.${secret}`;
  }

  /** Null: unknown, expired, ended or reused token; the caller answers 401. */
  async refresh(token: string, now = new Date()): Promise<Refreshed | null> {
    const parsed = parse(token);
    if (!parsed) return null;
    const session = await this.sessions.findById(parsed.id);
    if (!session || session.expiresAt <= now) return null;
    const presented = hash(parsed.secret);

    if (sameHash(session.tokenHash, presented)) {
      const secret = newSecret();
      const rotated = await this.sessions.rotate(session.id, {
        fromHash: session.tokenHash,
        toHash: hash(secret),
        at: now,
        expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
      });
      if (rotated)
        return { userId: session.userId, token: `${session.id}.${secret}` };
      // A parallel refresh rotated first: this token is now the previous one, inside the grace.
      return { userId: session.userId, token: null };
    }

    if (sameHash(session.previousHash, presented)) {
      const rotatedAt = session.rotatedAt?.getTime() ?? 0;
      if (now.getTime() - rotatedAt <= ROTATION_GRACE_MS)
        return { userId: session.userId, token: null };
      // An old token came back after its replacement was handed out: someone holds a copy.
      await this.sessions.delete(session.id);
    }
    return null;
  }

  /** Sign-out: this device's session is gone, the others stay. */
  async end(token: string): Promise<void> {
    const parsed = parse(token);
    if (!parsed) return;
    const session = await this.sessions.findById(parsed.id);
    const presented = hash(parsed.secret);
    // Only the holder of a current or just-rotated token may end it, not anyone knowing an id.
    if (
      session &&
      (sameHash(session.tokenHash, presented) ||
        sameHash(session.previousHash, presented))
    )
      await this.sessions.delete(session.id);
  }

  /** Signs the user out everywhere: every refresh token stops working at once. */
  async endAll(userId: string): Promise<void> {
    await this.sessions.deleteAllForUser(userId);
  }
}

function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

function parse(token: string): { id: string; secret: string } | null {
  const [id, secret, ...rest] = token.split('.');
  if (rest.length || !id || !secret || !UUID.test(id)) return null;
  return { id, secret };
}
