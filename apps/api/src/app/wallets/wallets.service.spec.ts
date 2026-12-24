import { InMemoryWalletsRepository } from './in-memory-wallets.repository';
import { WalletsService } from './wallets.service';

describe('WalletsService', () => {
  let service: WalletsService;

  beforeEach(() => {
    service = new WalletsService(new InMemoryWalletsRepository());
  });

  const black = {
    source: 'monobank',
    currency: 'UAH',
    name: 'Mono Black',
  } as const;

  it('answers a taken name with 409 wallet-name-taken, on create and rename', async () => {
    const b = await service.create('alice', black);
    const w = await service.create('alice', { ...black, name: 'Mono White' });
    const taken = {
      response: { statusCode: 409, code: 'wallet-name-taken' },
    };
    await expect(service.create('alice', black)).rejects.toMatchObject(taken);
    await expect(service.rename('alice', w.id, b.name)).rejects.toMatchObject(
      taken,
    );
  });

  it('wants a currency for a bank wallet and none for cash', async () => {
    const invalid = {
      response: { code: 'invalid-request', params: { fields: ['currency'] } },
    };
    await expect(
      service.create('alice', { ...black, currency: null }),
    ).rejects.toMatchObject(invalid);
    await expect(
      service.create('alice', {
        source: 'cash',
        currency: 'UAH',
        name: 'Cash',
      }),
    ).rejects.toMatchObject(invalid);
  });

  it('404 for renaming or deleting a wallet that is not the user’s', async () => {
    const b = await service.create('alice', black);
    await expect(service.rename('bob', b.id, 'Mine')).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.remove('bob', b.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  describe('requireFor', () => {
    it('gives the user’s wallet of that source', async () => {
      const b = await service.create('alice', black);
      await expect(
        service.requireFor('alice', b.id, 'monobank'),
      ).resolves.toEqual(b);
    });

    it('404 for another user’s wallet, the same as for an unknown id', async () => {
      const b = await service.create('alice', black);
      await expect(
        service.requireFor('bob', b.id, 'monobank'),
      ).rejects.toMatchObject({
        status: 404,
      });
    });

    it('400 invalid-request when the wallet holds another source', async () => {
      const b = await service.create('alice', black);
      await expect(
        service.requireFor('alice', b.id, 'wise'),
      ).rejects.toMatchObject({
        response: { code: 'invalid-request', params: { fields: ['walletId'] } },
      });
    });
  });
});
