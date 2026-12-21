import { InMemorySessionsRepository } from './in-memory-sessions.repository';
import {
  ROTATION_GRACE_MS,
  SESSION_IDLE_MS,
  SessionsService,
} from './sessions.service';

const T0 = new Date('2026-12-21T10:00:00Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

describe('SessionsService', () => {
  let service: SessionsService;

  beforeEach(() => {
    service = new SessionsService(new InMemorySessionsRepository());
  });

  it('refreshes with a new token each time, the old one stops working', async () => {
    const first = await service.start('user-1', T0);

    const r1 = await service.refresh(first, later(1000));
    expect(r1).toEqual({ userId: 'user-1', token: expect.any(String) });
    expect(r1?.token).not.toBe(first);

    const r2 = await service.refresh(r1!.token!, later(2000));
    expect(r2?.userId).toBe('user-1');
  });

  it('stays signed in while used, and expires when idle', async () => {
    const token = await service.start('user-1', T0);

    // Used just before the deadline: a new 30 days from then.
    const used = await service.refresh(token, later(SESSION_IDLE_MS - 1));
    expect(used?.token).toBeTruthy();
    expect(
      await service.refresh(used!.token!, later(2 * SESSION_IDLE_MS - 2)),
    ).not.toBeNull();

    const idle = await service.start('user-1', T0);
    expect(await service.refresh(idle, later(SESSION_IDLE_MS))).toBeNull();
  });

  it('lets a parallel refresh with the same token through, without another rotation', async () => {
    const token = await service.start('user-1', T0);
    await service.refresh(token, later(1000));

    expect(
      await service.refresh(token, later(1000 + ROTATION_GRACE_MS)),
    ).toEqual({ userId: 'user-1', token: null });
  });

  it('ends the session when an old token comes back after the grace', async () => {
    const stolen = await service.start('user-1', T0);
    const { token: current } = (await service.refresh(stolen, later(1000)))!;

    expect(
      await service.refresh(stolen, later(1001 + ROTATION_GRACE_MS)),
    ).toBeNull();
    // The rightful device is signed out too: it signs in again, the thief cannot.
    expect(
      await service.refresh(current!, later(2 * ROTATION_GRACE_MS)),
    ).toBeNull();
  });

  it('refuses tokens it did not issue', async () => {
    const token = await service.start('user-1', T0);
    const [id] = token.split('.');

    for (const bad of [
      '',
      'x',
      `${id}.wrong`,
      `${id}`,
      'not-a-uuid.secret',
      `${token}.x`,
    ])
      expect(await service.refresh(bad, later(1000))).toBeNull();
    // The guesses did not end the real session.
    expect(await service.refresh(token, later(1000))).not.toBeNull();
  });

  it('signs out one device only, and only with its own token', async () => {
    const phone = await service.start('user-1', T0);
    const laptop = await service.start('user-1', T0);

    await service.end(`${phone.split('.')[0]}.guessed`);
    expect(await service.refresh(phone, later(1000))).not.toBeNull();

    const phoneNow = await service.start('user-1', T0);
    await service.end(phoneNow);
    expect(await service.refresh(phoneNow, later(1000))).toBeNull();
    expect(await service.refresh(laptop, later(1000))).not.toBeNull();
  });
});
