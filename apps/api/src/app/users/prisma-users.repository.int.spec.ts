// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaUsersRepository } from './prisma-users.repository';
import { UserExistsError } from './users.repository';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

describe('PrismaUsersRepository locale', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE users CASCADE`);

  it('has no language until one is picked, then keeps it', async () => {
    const users = new PrismaUsersRepository(prisma);
    const alice = await users.create({ email: 'alice@test.local' });
    expect(alice.locale).toBeNull();

    await users.setLocale(alice.id, 'uk');

    expect((await users.findByEmail('alice@test.local'))?.locale).toBe('uk');
  });

  it('refuses a language the app does not have (CHECK)', async () => {
    const { id } = await prisma.user.create({
      data: { email: 'bob@test.local' },
    });
    await expect(
      prisma.user.update({ where: { id }, data: { locale: 'de' } }),
    ).rejects.toThrow();
  });
});

describe('PrismaUsersRepository email confirmation', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE users CASCADE`);

  it('starts unconfirmed, then confirms and drops a password', async () => {
    const users = new PrismaUsersRepository(prisma);
    const carol = await users.create({
      email: 'carol@test.local',
      passwordHash: 'hash',
    });
    expect(carol.emailVerifiedAt).toBeNull();

    expect(
      (await users.markEmailVerified(carol.id)).emailVerifiedAt,
    ).toBeInstanceOf(Date);
    expect(
      (await users.setPasswordHash(carol.id, null)).passwordHash,
    ).toBeNull();
  });
});

describe('PrismaUsersRepository provider accounts', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE users CASCADE`);

  it('creates a user with a provider account, links another, and finds by either', async () => {
    const users = new PrismaUsersRepository(prisma);
    const dana = await users.create({
      email: 'dana@test.local',
      oauth: { provider: 'google', subject: 'g-1' },
      emailVerifiedAt: new Date(),
    });
    await users.linkOAuth(dana.id, { provider: 'github', subject: '12345' });

    expect(
      (await users.findByOAuth({ provider: 'google', subject: 'g-1' }))?.id,
    ).toBe(dana.id);
    expect(
      (await users.findByOAuth({ provider: 'github', subject: '12345' }))?.id,
    ).toBe(dana.id);
    expect(
      await users.findByOAuth({ provider: 'linkedin', subject: 'g-1' }),
    ).toBeNull();
  });

  it('refuses a provider account that belongs to someone else, and a provider it does not know', async () => {
    const users = new PrismaUsersRepository(prisma);
    await users.create({
      email: 'erin@test.local',
      oauth: { provider: 'google', subject: 'g-2' },
    });
    await expect(
      users.create({
        email: 'frank@test.local',
        oauth: { provider: 'google', subject: 'g-2' },
      }),
    ).rejects.toThrow(UserExistsError);
    // Nothing half-created: the user row went with the failed link.
    expect(await users.findByEmail('frank@test.local')).toBeNull();

    const { id } = await users.create({ email: 'gina@test.local' });
    await expect(
      prisma.oAuthAccount.create({
        data: { provider: 'myspace', subject: '1', userId: id },
      }),
    ).rejects.toThrow();
  });

  it('removes provider accounts with the user', async () => {
    const users = new PrismaUsersRepository(prisma);
    const { id } = await users.create({
      email: 'hank@test.local',
      oauth: { provider: 'linkedin', subject: 'li-1' },
    });
    await prisma.user.delete({ where: { id } });
    expect(await prisma.oAuthAccount.count()).toBe(0);
  });
});

describe('PrismaUsersRepository name', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE users CASCADE`);

  it('creates with a name or without, and sets one later', async () => {
    const users = new PrismaUsersRepository(prisma);
    const ann = await users.create({ email: 'ann@test.local', name: 'Ann' });
    expect(ann.name).toBe('Ann');

    const bob = await users.create({ email: 'bob@test.local' });
    expect(bob.name).toBeNull();
    expect((await users.setName(bob.id, 'Bob')).name).toBe('Bob');
    expect((await users.findById(bob.id))?.name).toBe('Bob');
  });

  it('refuses an empty name and one over 100 characters (CHECK)', async () => {
    const { id } = await prisma.user.create({
      data: { email: 'eve@test.local' },
    });
    for (const name of ['', 'x'.repeat(101)])
      await expect(
        prisma.user.update({ where: { id }, data: { name } }),
      ).rejects.toThrow();
  });
});
