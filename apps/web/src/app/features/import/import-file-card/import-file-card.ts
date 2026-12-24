import type {
  ImportLineError,
  Wallet,
  WalletReason,
} from '@ledger-ai/shared/models';
import { importLineErrorText } from '../../../core/http/api-error-text';
import { intlLocale } from '../../../shared/intl-locale';
import { Component, computed, input, output, signal } from '@angular/core';
import { FORMAT_LABELS, SOURCE_LABELS } from '../../../shared/labels';
import { Spinner } from '../../../shared/spinner/spinner';
import {
  importErrorOf,
  needsTimeZone,
  previewOf,
  resultOf,
  unreadableMessageOf,
  walletAsked,
  walletCandidates,
  type FileItem,
} from '../import-file';
import { ImportPreviewTable } from '../import-preview-table/import-preview-table';
import {
  deviceUtcOffset,
  utcOffsetChoices,
  utcOffsetLabel,
} from '../utc-offset';

const REASONS: Readonly<Record<WalletReason, string>> = {
  overlap: $localize`Same as the rows of this file already imported.`,
  balance: $localize`Its balances continue this wallet's.`,
  'only-one': $localize`Your only wallet for this card currency.`,
};

/**
 * One picked file as the page lists it: what the server read, what an import did, and what the
 * user can change here (remove it, correct its time zone, pick or make its wallet). It only
 * shows the state the page gives it and reports those choices; requests stay with the page.
 */
@Component({
  selector: 'la-import-file-card',
  templateUrl: './import-file-card.html',
  styleUrl: './import-file-card.scss',
  imports: [ImportPreviewTable, Spinner],
})
export class ImportFileCard {
  readonly item = input.required<FileItem>();
  /** All the user's wallets; the card offers those of its bank and card currency. */
  readonly wallets = input<readonly Wallet[]>([]);
  /** An import is running: nothing can be removed or changed meanwhile. */
  readonly importing = input(false);
  readonly remove = output<void>();
  /** The statement's offset from UTC in minutes, as the user picked it. */
  readonly timeZoneChange = output<number>();
  readonly walletChange = output<string>();
  /** The name of a new wallet for this card. */
  readonly walletCreate = output<string>();

  protected readonly formatLabels = FORMAT_LABELS;
  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly offsetChoices = utcOffsetChoices(deviceUtcOffset());
  protected readonly offsetLabel = utcOffsetLabel;
  private readonly locale = intlLocale();
  protected lineErrorText(e: ImportLineError): string {
    return importLineErrorText(e, this.locale);
  }

  protected readonly preview = computed(() => previewOf(this.item()));
  protected readonly result = computed(() => resultOf(this.item()));
  protected readonly importError = computed(() => importErrorOf(this.item()));
  protected readonly unreadableMessage = computed(() =>
    unreadableMessageOf(this.item()),
  );
  protected readonly needsTimeZone = computed(() => needsTimeZone(this.item()));
  protected readonly removeLabel = computed(
    () => $localize`Remove ${this.item().file.name}:fileName:`,
  );

  protected readonly asked = computed(() => walletAsked(this.item()));
  protected readonly candidates = computed(() => {
    const asked = this.asked();
    return asked ? walletCandidates(asked, this.wallets()) : [];
  });
  protected readonly walletName = computed(
    () => this.wallets().find((w) => w.id === this.item().walletId)?.name,
  );
  /** Why the wallet shown was picked, while it is still the server's pick. */
  protected readonly reasonText = computed(() => {
    const asked = this.asked();
    const it = this.item();
    return asked?.reason &&
      !it.walletChosen &&
      it.walletId === asked.suggestedId
      ? REASONS[asked.reason]
      : null;
  });
  /** The "+ New wallet…" option was picked: a name field instead of the list. */
  protected readonly creating = signal(false);
  protected readonly newName = signal('');

  protected chooseTimeZone(value: string): void {
    this.timeZoneChange.emit(+value);
  }

  protected chooseWallet(value: string): void {
    if (value === 'new') {
      this.creating.set(true);
      return;
    }
    if (value) this.walletChange.emit(value);
  }

  protected createWallet(): void {
    const name = this.newName().trim();
    if (!name) return;
    this.walletCreate.emit(name);
    this.creating.set(false);
    this.newName.set('');
  }

  protected cancelCreate(): void {
    this.creating.set(false);
    this.newName.set('');
  }
}
