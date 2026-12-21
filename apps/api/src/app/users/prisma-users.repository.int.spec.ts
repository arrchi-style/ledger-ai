// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaUsersRepository } from './prisma-users.repository';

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
