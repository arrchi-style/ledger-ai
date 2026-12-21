import {
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

export type SwipeDirection = 'left' | 'right';

/** Movement before the gesture is read as a swipe or a scroll: a tap wobbles a few pixels. */
const INTENT_PX = 10;
/** A slow drag commits from this far... */
export const COMMIT_PX = 80;
/** ...a flick from this far, when it ends at least this fast. */
const FLICK_PX = 24;
const FLICK_PX_PER_MS = 0.4;
const FLICK_PAUSE_MS = 100;

/**
 * A horizontal swipe by finger or pen (a mouse drag stays a text selection). The page keeps its
 * vertical scrolling (`touch-action: pan-y`); a move that starts more vertical than horizontal is
 * left to it. While the swipe is under way `swipeMove` reports how far it has gone in
 * `direction` (never below 0); `swipeEnd` says whether it went far or fast enough to count. A tap
 * that turned into a swipe does not also click what it started on.
 */
@Directive({
  selector: '[laSwipe]',
  host: {
    // touch-action: pan-y, in styles.scss: the page keeps its vertical scroll
    '[class.swipeable]': '!swipeDisabled()',
    '(pointerdown)': 'down($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'up($event)',
    '(pointercancel)': 'cancel()',
  },
})
export class Swipe {
  readonly direction = input.required<SwipeDirection>({ alias: 'laSwipe' });
  readonly swipeDisabled = input(false);

  readonly swipeMove = output<number>();
  readonly swipeEnd = output<boolean>();

  private readonly element =
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private start: { id: number; x: number; y: number } | null = null;
  private swiping = false;
  private last = { x: 0, t: 0, speed: 0 };
  /** The click a finished swipe would fire on its target. */
  private swallowClick = false;

  constructor() {
    // Capture phase, so links and buttons under the finger never see that click.
    const swallow = (e: Event) => {
      if (!this.swallowClick) return;
      this.swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    this.element.addEventListener('click', swallow, true);
    inject(DestroyRef).onDestroy(() =>
      this.element.removeEventListener('click', swallow, true),
    );
  }

  protected down(e: PointerEvent): void {
    this.swallowClick = false;
    if (this.swipeDisabled() || e.pointerType === 'mouse' || !e.isPrimary)
      return;
    this.start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.swiping = false;
    this.last = { x: e.clientX, t: e.timeStamp, speed: 0 };
  }

  protected move(e: PointerEvent): void {
    const start = this.start;
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!this.swiping) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < INTENT_PX) return;
      if (Math.abs(dx) <= Math.abs(dy) || this.along(dx) <= 0) {
        this.start = null; // a scroll, or a move the other way: not ours
        return;
      }
      this.swiping = true;
      this.element.setPointerCapture?.(e.pointerId);
    }
    const dt = e.timeStamp - this.last.t;
    if (dt > 0) this.last.speed = this.along(e.clientX - this.last.x) / dt;
    this.last.x = e.clientX;
    this.last.t = e.timeStamp;
    this.swipeMove.emit(Math.max(0, this.along(dx)));
  }

  protected up(e: PointerEvent): void {
    const start = this.start;
    if (!start || e.pointerId !== start.id) return;
    this.start = null;
    if (!this.swiping) return;
    this.swiping = false;
    this.swallowClick = true;
    const distance = this.along(e.clientX - start.x);
    // a finger that stopped before lifting is no flick, however fast it moved before
    const speed =
      e.timeStamp - this.last.t > FLICK_PAUSE_MS ? 0 : this.last.speed;
    const flick = distance >= FLICK_PX && speed >= FLICK_PX_PER_MS;
    this.swipeEnd.emit(distance >= COMMIT_PX || flick);
  }

  /** The browser took the gesture over (a scroll, a system gesture): nothing happens. */
  protected cancel(): void {
    const wasSwiping = this.swiping;
    this.start = null;
    this.swiping = false;
    if (wasSwiping) this.swipeEnd.emit(false);
  }

  /** A horizontal distance, positive in `direction`. */
  private along(dx: number): number {
    return this.direction() === 'right' ? dx : -dx;
  }
}
