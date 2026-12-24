import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  apiErrorBody,
  type SourceId,
  type Wallet,
} from '@ledger-ai/shared/models';
import {
  NewWallet,
  WalletNameTakenError,
  WalletsRepository,
} from './wallets.repository';

const invalid = (field: string, message: string) =>
  new BadRequestException(
    apiErrorBody(400, 'invalid-request', message, { fields: [field] }),
  );

function nameTakenAsConflict(e: unknown): never {
  if (e instanceof WalletNameTakenError)
    throw new ConflictException(
      apiErrorBody(409, 'wallet-name-taken', 'A wallet with this name exists'),
    );
  throw e;
}

/** Wallets and the one rule other modules need: a row may only go to its owner's wallet of its source. */
@Injectable()
export class WalletsService {
  constructor(private readonly repository: WalletsRepository) {}

  list(userId: string): Promise<Wallet[]> {
    return this.repository.list(userId);
  }

  /**
   * Cash is one wallet in any currency (null); a card or a balance has one currency, which the
   * import matches statements by.
   */
  async create(userId: string, wallet: NewWallet): Promise<Wallet> {
    if (wallet.source === 'cash' ? wallet.currency : !wallet.currency)
      throw invalid(
        'currency',
        'A cash wallet has no currency; any other wallet needs one',
      );
    return this.repository.create(userId, wallet).catch(nameTakenAsConflict);
  }

  async rename(userId: string, id: string, name: string): Promise<Wallet> {
    const wallet = await this.repository
      .rename(userId, id, name)
      .catch(nameTakenAsConflict);
    if (!wallet) throw new NotFoundException(`Wallet ${id} not found`);
    return wallet;
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.repository.delete(userId, id)))
      throw new NotFoundException(`Wallet ${id} not found`);
  }

  /**
   * The wallet a row of `source` is being put in: 404 when it is not the user's (the same answer
   * as for an id that does not exist, so ids of others reveal nothing), 400 when it holds another
   * source's rows.
   */
  async requireFor(
    userId: string,
    walletId: string,
    source: SourceId,
  ): Promise<Wallet> {
    const wallet = await this.repository.findById(userId, walletId);
    if (!wallet) throw new NotFoundException(`Wallet ${walletId} not found`);
    if (wallet.source !== source)
      throw invalid('walletId', `The wallet is not a ${source} wallet`);
    return wallet;
  }
}
