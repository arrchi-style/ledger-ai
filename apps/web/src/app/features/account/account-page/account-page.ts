import { Component, inject, signal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService, type AccountInfo } from '../../../core/auth/auth.service';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { TimeZoneSetting } from '../time-zone-setting/time-zone-setting';
import { WalletSettings } from '../wallet-settings/wallet-settings';

/** What the confirmation field takes. */
type Proof = 'password' | 'email' | 'either';
type Account = AccountInfo & { readonly proof: Proof };

const proofFor = (a: AccountInfo): Proof =>
  !a.hasPassword ? 'email' : a.hasProvider ? 'either' : 'password';

/**
 * Who is signed in, the privacy notice, and deleting the account. Deleting asks for proof once
 * more: the password, or the email for an account that signs in only through a provider.
 */
@Component({
  selector: 'la-account-page',
  templateUrl: './account-page.html',
  styleUrl: './account-page.scss',
  imports: [ReactiveFormsModule, RouterLink, TimeZoneSetting, WalletSettings],
})
export class AccountPage {
  private readonly auth = inject(AuthService);

  protected readonly account = signal<Account | null>(null);
  protected readonly loadFailed = signal(false);
  /** The delete form is shown only after a first, harmless click. */
  protected readonly confirming = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal('');
  protected readonly proof = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });
  protected readonly form = new FormGroup({ proof: this.proof });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loadFailed.set(false);
    this.auth.account().subscribe({
      next: (account) =>
        this.account.set({ ...account, proof: proofFor(account) }),
      error: () => this.loadFailed.set(true),
    });
  }

  protected startDelete(): void {
    this.confirming.set(true);
    this.error.set('');
  }

  protected cancel(): void {
    this.confirming.set(false);
    this.proof.reset();
    this.error.set('');
  }

  protected delete(): void {
    const account = this.account();
    if (!account || this.proof.invalid || this.pending()) return;
    const value = this.proof.value;
    this.pending.set(true);
    this.error.set('');
    this.auth
      .deleteAccount(
        account.proof === 'password'
          ? { password: value }
          : account.proof === 'email'
            ? { email: value }
            : { password: value, email: value },
      )
      .subscribe({
        error: (e: unknown) => {
          this.pending.set(false);
          this.error.set(this.messageFor(e, account));
        },
      });
  }

  private messageFor(e: unknown, account: Account): string {
    if (e instanceof ApiError && e.code === 'wrong-confirmation')
      return account.proof === 'password'
        ? $localize`The password does not match.`
        : account.proof === 'email'
          ? $localize`The email does not match.`
          : $localize`Neither the password nor the email matches.`;
    if (e instanceof ApiError && e.status === 429)
      return $localize`Too many attempts. Wait a minute and try again.`;
    return e instanceof ApiError ? e.message : $localize`Something went wrong.`;
  }
}
