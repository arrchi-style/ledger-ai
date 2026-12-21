/**
 * jsdom has <dialog> but not its methods. The minimum a test needs: showModal() opens (and, like
 * a browser, refuses an element that is not in the document or already open), close() closes and
 * fires `close`. Browsers fire `close` a task later; here it is at once, which the code under test
 * must handle anyway. No focus trap or inert page: those stay the browser's, covered by e2e.
 */
export function stubDialog(): void {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === 'function') return;
  proto.showModal = function (this: HTMLDialogElement) {
    if (!this.isConnected || this.open)
      throw new DOMException('Cannot open', 'InvalidStateError');
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

/** A matchMedia whose `change` a test fires by hand. */
export function fakeMatchMedia(): {
  readonly install: () => void;
  readonly change: (matches: boolean) => void;
  readonly listeners: () => number;
} {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const list = {
    matches: false,
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) =>
      listeners.add(l),
    removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) =>
      listeners.delete(l),
  };
  return {
    install: () => {
      globalThis.matchMedia = (() => list) as unknown as typeof matchMedia;
    },
    change: (matches) => {
      list.matches = matches;
      for (const l of listeners) l({ matches } as MediaQueryListEvent);
    },
    listeners: () => listeners.size,
  };
}

/**
 * A finger moving along `xs` (from y = 100, `dy` lower at each step), `stepMs` apart, then lifted
 * (or, with `end: 'pointercancel'`, taken over by the browser).
 * jsdom has no PointerEvent: a MouseEvent with the pointer fields is what the handlers read.
 */
export function swipe(
  el: Element,
  xs: readonly number[],
  {
    dy = 0,
    stepMs = 50,
    type = 'touch',
    end = 'pointerup',
  }: { dy?: number; stepMs?: number; type?: string; end?: string } = {},
): void {
  let t = 1000;
  const fire = (name: string, i: number) => {
    const e = new MouseEvent(name, {
      bubbles: true,
      cancelable: true,
      clientX: xs[i],
      clientY: 100 + dy * i,
    });
    Object.defineProperties(e, {
      pointerId: { value: 1 },
      pointerType: { value: type },
      isPrimary: { value: true },
      timeStamp: { value: t },
    });
    el.dispatchEvent(e);
  };
  fire('pointerdown', 0);
  for (let i = 1; i < xs.length; i++) {
    t += stepMs;
    fire('pointermove', i);
  }
  fire(end, xs.length - 1);
}
