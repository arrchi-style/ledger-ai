import {
  afterRenderEffect,
  Component,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { Swipe } from '../../../shared/swipe';

/** Something that can take the focus back when the drawer's opener cannot (it was hidden). */
export interface FocusTarget {
  focus(): void;
}

/**
 * A side drawer on a native modal <dialog>: the browser gives the focus trap, Esc, an inert page
 * behind and the backdrop. It knows nothing of what it holds; it only keeps `open` and the dialog
 * in step and closes itself when the user is done (close button, backdrop, Esc, a swipe back to the
 * right, a new navigation, or the screen growing past `closeAtMedia`).
 */
@Component({
  selector: 'la-nav-drawer',
  imports: [Swipe],
  templateUrl: './nav-drawer.html',
  styleUrl: './nav-drawer.scss',
})
export class NavDrawer {
  /** Two-way: the parent opens it; every way of closing writes false back. */
  readonly open = model(false);
  /** The dialog's accessible name. */
  readonly label = input.required<string>();
  /** The dialog's id, for the opener's aria-controls. */
  readonly dialogId = input.required<string>();
  /** A media query at which the drawer is not needed any more, e.g. the desktop breakpoint. */
  readonly closeAtMedia = input<string | null>(null);
  /** Takes the focus on close when the opener is gone or hidden (the menu button on desktop). */
  readonly fallbackFocus = input<FocusTarget | null>(null);

  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly document = inject(DOCUMENT);

  /** Body overflow before the drawer locked the page, restored as it was on close. */
  private savedOverflow: string | null = null;
  /** The element focused when the drawer opened: the focus goes back there on close. */
  private opener: HTMLElement | null = null;
  /** How far a swipe has pulled the panel to the right; it follows the finger. */
  protected readonly offset = signal(0);
  protected readonly dragging = signal(false);

  /** A backdrop click must start on the backdrop too: a drag out of the panel is no click away. */
  private pressedOnBackdrop = false;

  constructor() {
    // open → dialog. The dialog → open direction is the (close) event, so the two never differ
    // for longer than one event: whatever closes the dialog (Esc, close(), the browser) ends there.
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.open() && !dialog.open) this.show(dialog);
      else if (!this.open() && dialog.open) dialog.close();
    });

    // On the start of a navigation, not its end: one already under way when the drawer opened (the
    // first one, still loading its route on a slow phone) must not close it a moment later. A
    // link tapped in the drawer closes it at once, without waiting for the route to load.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.open.set(false));

    effect((onCleanup) => {
      const query = this.closeAtMedia();
      const media = query ? globalThis.matchMedia?.(query) : undefined;
      if (!media) return;
      const closeIfMatches = (e: MediaQueryListEvent) => {
        if (e.matches) this.open.set(false);
      };
      media.addEventListener('change', closeIfMatches);
      onCleanup(() => media.removeEventListener('change', closeIfMatches));
    });

    // Removed while open (signed out from inside it): the page must not stay locked.
    inject(DestroyRef).onDestroy(() => this.unlockScroll());
  }

  protected close(): void {
    this.open.set(false);
  }

  /** The dialog's close event, however it was closed. */
  protected closed(): void {
    this.unlockScroll();
    this.restoreFocus();
    this.open.set(false);
  }

  protected drag(distance: number): void {
    this.dragging.set(true);
    this.offset.set(distance);
  }

  /** Far or fast enough: closed; otherwise the panel slides back into place. */
  protected released(commit: boolean): void {
    this.dragging.set(false);
    this.offset.set(0);
    if (commit) this.close();
  }

  protected pressed(event: Event): void {
    this.pressedOnBackdrop = event.target === event.currentTarget;
  }

  /**
   * The panel fills the dialog, so a click whose target is the dialog itself landed on the
   * backdrop. Clicks inside the panel, and drags that start there, keep it open.
   */
  protected clicked(event: MouseEvent): void {
    const onBackdrop =
      this.pressedOnBackdrop && event.target === event.currentTarget;
    this.pressedOnBackdrop = false;
    if (onBackdrop) this.close();
  }

  /**
   * A tap on the backdrop. iPhone Safari sends no click for it (the backdrop is not a link or a
   * button), so a touch closes here: on a lift over the backdrop too, not a drag that ended on
   * the panel. preventDefault stops the click the browser would make up afterwards, which would
   * land on the page uncovered by then.
   */
  protected tapped(event: TouchEvent): void {
    const dialog = event.currentTarget as HTMLElement;
    const touch = event.changedTouches[0];
    const pressed = this.pressedOnBackdrop;
    this.pressedOnBackdrop = false;
    if (!pressed || event.target !== dialog || !touch) return;
    const under = this.document.elementFromPoint?.(
      touch.clientX,
      touch.clientY,
    );
    if (under !== dialog) return;
    event.preventDefault();
    this.close();
  }

  private show(dialog: HTMLDialogElement): void {
    const active = this.document.activeElement;
    this.opener = active instanceof HTMLElement ? active : null;
    try {
      dialog.showModal();
    } catch {
      // Not connected or already open elsewhere: report it closed instead of pretending.
      this.open.set(false);
      return;
    }
    this.lockScroll();
  }

  private lockScroll(): void {
    if (this.savedOverflow !== null) return;
    const body = this.document.body;
    this.savedOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
  }

  private unlockScroll(): void {
    if (this.savedOverflow === null) return;
    this.document.body.style.overflow = this.savedOverflow;
    this.savedOverflow = null;
  }

  /**
   * The browser returns the focus to the opener itself, but not when the opener is hidden by
   * then (the menu button above the desktop breakpoint): the focus would drop to <body>.
   */
  private restoreFocus(): void {
    const opener = this.opener;
    this.opener = null;
    if (opener?.isConnected && isVisible(opener)) opener.focus();
    else this.fallbackFocus()?.focus();
  }
}

function isVisible(el: HTMLElement): boolean {
  // checkVisibility is missing in older engines (and jsdom): treat as visible there.
  return typeof el.checkVisibility === 'function' ? el.checkVisibility() : true;
}
