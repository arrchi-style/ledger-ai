import type { Wallet } from '@ledger-ai/shared/models';

export type NewWallet = Omit<Wallet, 'id'>;

/** The name is taken by another of the user's wallets (unique per user). */
export class WalletNameTakenError extends Error {
  constructor() {
    super('Wallet name taken');
  }
}

/** Storage of wallets: Postgres in the app, in memory in unit tests. */
export abstract class WalletsRepository {
  /** The user's wallets, by name. */
  abstract list(userId: string): Promise<Wallet[]>;
  /** Null when there is none or it is another user's. */
  abstract findById(userId: string, id: string): Promise<Wallet | null>;
  /** @throws WalletNameTakenError */
  abstract create(userId: string, wallet: NewWallet): Promise<Wallet>;
  /** Null when the user has no such wallet. @throws WalletNameTakenError */
  abstract rename(
    userId: string,
    id: string,
    name: string,
  ): Promise<Wallet | null>;
  /** Its rows stay, without a wallet. False when the user has no such wallet. */
  abstract delete(userId: string, id: string): Promise<boolean>;
}
