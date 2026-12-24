import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  apiErrorBody,
  SOURCES,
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

  /** The user's wallets a statement of this bank and currency may go to. */
  async ofKind(
    userId: string,
    source: SourceId,
    currency: string,
  ): Promise<Wallet[]> {
    return (await this.repository.list(userId)).filter(
      (w) => w.source === source && w.currency === currency,
    );
  }

  /**
   * The wallet of a Wise balance or a Binance coin: one per currency, made on first use as
   * "Wise · EUR". If the user already has two (made by hand), the first by name.
   */
  async ensure(
    userId: string,
    source: SourceId,
    currency: string,
  ): Promise<Wallet> {
    const [found] = await this.ofKind(userId, source, currency);
    if (found) return found;
    const name = `${SOURCES[source].label} · ${currency}`;
    // A wallet of another kind may hold the name already (renamed by the user): then "… 2".
    for (let n = 1; ; n++) {
      try {
        return await this.repository.create(userId, {
          source,
          currency,
          name: n === 1 ? name : `${name} ${n}`,
        });
      } catch (e) {
        if (!(e instanceof WalletNameTakenError) || n >= 10) throw e;
      }
    }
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
