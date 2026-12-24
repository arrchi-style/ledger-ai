import { randomUUID } from 'node:crypto';
import type { Wallet } from '@ledger-ai/shared/models';
import {
  NewWallet,
  WalletNameTakenError,
  WalletsRepository,
} from './wallets.repository';

const byName = (a: Wallet, b: Wallet) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

export class InMemoryWalletsRepository extends WalletsRepository {
  private readonly rows: (Wallet & { userId: string })[] = [];

  private own(userId: string) {
    return this.rows.filter((r) => r.userId === userId);
  }

  private assertFree(userId: string, name: string, exceptId?: string) {
    if (this.own(userId).some((r) => r.name === name && r.id !== exceptId))
      throw new WalletNameTakenError();
  }

  async list(userId: string): Promise<Wallet[]> {
    return this.own(userId).map(strip).sort(byName);
  }

  async findById(userId: string, id: string): Promise<Wallet | null> {
    const row = this.own(userId).find((r) => r.id === id);
    return row ? strip(row) : null;
  }

  async create(userId: string, wallet: NewWallet): Promise<Wallet> {
    this.assertFree(userId, wallet.name);
    const row = { ...wallet, id: randomUUID(), userId };
    this.rows.push(row);
    return strip(row);
  }

  async rename(
    userId: string,
    id: string,
    name: string,
  ): Promise<Wallet | null> {
    const index = this.rows.findIndex(
      (r) => r.userId === userId && r.id === id,
    );
    if (index < 0) return null;
    this.assertFree(userId, name, id);
    this.rows[index] = { ...this.rows[index], name };
    return strip(this.rows[index]);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const index = this.rows.findIndex(
      (r) => r.userId === userId && r.id === id,
    );
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }
}

function strip({ id, source, currency, name }: Wallet): Wallet {
  return { id, source, currency, name };
}
