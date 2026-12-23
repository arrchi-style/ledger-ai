import { randomUUID } from 'node:crypto';
import {
  type NewSession,
  type Rotation,
  type Session,
  SessionsRepository,
} from './sessions.repository';

export class InMemorySessionsRepository extends SessionsRepository {
  private readonly sessions = new Map<string, Session>();

  async create(session: NewSession): Promise<Session> {
    const created: Session = {
      ...session,
      id: randomUUID(),
      previousHash: null,
      rotatedAt: null,
    };
    this.sessions.set(created.id, created);
    return created;
  }

  async findById(id: string): Promise<Session | null> {
    return this.sessions.get(id) ?? null;
  }

  async rotate(id: string, rotation: Rotation): Promise<boolean> {
    const session = this.sessions.get(id);
    if (!session || session.tokenHash !== rotation.fromHash) return false;
    this.sessions.set(id, {
      ...session,
      tokenHash: rotation.toHash,
      previousHash: rotation.fromHash,
      rotatedAt: rotation.at,
      expiresAt: rotation.expiresAt,
    });
    return true;
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(id);
  }

  async deleteExpired(userId: string, now: Date): Promise<void> {
    for (const [id, session] of this.sessions)
      if (session.userId === userId && session.expiresAt <= now)
        this.sessions.delete(id);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    for (const [id, session] of this.sessions)
      if (session.userId === userId) this.sessions.delete(id);
  }
}
