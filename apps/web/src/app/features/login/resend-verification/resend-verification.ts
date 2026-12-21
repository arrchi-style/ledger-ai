import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';

/**
 * "Send the link again". With a known email it is one button; without one (a stale link) it
 * asks for the address first. The API answers the same for any email, so this says "sent"
 * without knowing whether an account waits for it.
 */
@Component({
  selector: 'la-resend-verification',
  templateUrl: './resend-verification.html',
  styleUrl: './resend-verification.scss',
  imports: [FormsModule],
})
export class ResendVerification {
  private readonly auth = inject(AuthService);

  readonly email = input<string | null>(null);
  protected typed = '';
  protected readonly state = signal<'idle' | 'sending' | 'sent' | 'failed'>(
    'idle',
  );
  protected readonly error = signal('');

  protected resend(): void {
    const email = (this.email() ?? this.typed).trim();
    if (!email) {
      this.error.set($localize`Enter a valid email.`);
      this.state.set('failed');
      return;
    }
    this.state.set('sending');
    this.auth.resendVerification(email).subscribe({
      next: () => this.state.set('sent'),
      error: (e: unknown) => {
        this.error.set(authErrorMessage(e));
        this.state.set('failed');
      },
    });
  }
}
