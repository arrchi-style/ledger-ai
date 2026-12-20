import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
  effect,
} from '@angular/core';

/** The bits of Google Identity Services this app uses. */
interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: { credential: string }) => void;
      }): void;
      renderButton(
        parent: HTMLElement,
        options: Record<string, string | number>,
      ): void;
    };
  };
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let loading: Promise<GoogleIdentityServices> | null = null;

/** Loads Google's script once, only on a page that shows the button. */
function loadGoogle(): Promise<GoogleIdentityServices> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      resolve((window as unknown as { google: GoogleIdentityServices }).google);
    script.onerror = () => {
      loading = null; // allow a retry on the next render
      reject(new Error($localize`Could not load Google sign-in.`));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * "Sign in with Google" through Google Identity Services. Google shows its own popup and hands
 * back an ID token (a JWT signed by Google); the API verifies it and issues our own token.
 * No redirect, no client secret in the app: the client id is public by design.
 */
@Component({
  selector: 'la-google-sign-in',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #host></div>`,
})
export class GoogleSignIn {
  readonly clientId = input.required<string>();
  readonly credential = output<string>();
  readonly failed = output<string>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');

  constructor() {
    effect(() => {
      const clientId = this.clientId();
      const host = this.host().nativeElement;
      loadGoogle().then(
        (google) => {
          google.accounts.id.initialize({
            client_id: clientId,
            callback: ({ credential }) => this.credential.emit(credential),
          });
          google.accounts.id.renderButton(host, {
            theme: 'outline',
            size: 'large',
            text: 'continue_with',
            width: 320,
          });
        },
        (e: Error) => this.failed.emit(e.message),
      );
    });
  }
}
