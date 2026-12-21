import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { swipe } from '../../testing/dialog';
import { Swipe } from './swipe';

@Component({
  imports: [Swipe],
  template: `
    <div
      laSwipe="right"
      [swipeDisabled]="disabled()"
      (swipeMove)="moves.push($event)"
      (swipeEnd)="ends.push($event)"
    >
      <button type="button" (click)="clicks = clicks + 1">Inside</button>
    </div>
  `,
})
class Host {
  readonly disabled = signal(false);
  moves: number[] = [];
  ends: boolean[] = [];
  clicks = 0;
}

describe('Swipe', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector(
      'div',
    ) as HTMLElement;
    return { fixture, el, host: fixture.componentInstance };
  }

  it('keeps vertical scrolling to the browser', async () => {
    const { el } = await render();
    expect(el.classList).toContain('swipeable');
  });

  it('reports the distance as the finger moves and counts a long drag', async () => {
    const { el, host } = await render();
    swipe(el, [0, 20, 60, 100], { stepMs: 200 });
    expect(host.moves).toEqual([20, 60, 100]);
    expect(host.ends).toEqual([true]);
  });

  it('springs back from a short, slow drag', async () => {
    const { el, host } = await render();
    swipe(el, [0, 20, 40], { stepMs: 200 });
    expect(host.ends).toEqual([false]);
  });

  it('counts a short flick', async () => {
    const { el, host } = await render();
    swipe(el, [0, 15, 40], { stepMs: 20 });
    expect(host.ends).toEqual([true]);
  });

  it('leaves a vertical move to the page scroll', async () => {
    const { el, host } = await render();
    swipe(el, [0, 5, 10, 15], { dy: 30 });
    expect(host.moves).toEqual([]);
    expect(host.ends).toEqual([]);
  });

  it('ignores a move the other way, a mouse, and a disabled swipe', async () => {
    const { el, host, fixture } = await render();
    swipe(el, [200, 100, 0]);
    swipe(el, [0, 100, 200], { type: 'mouse' });
    host.disabled.set(true);
    await fixture.whenStable();
    swipe(el, [0, 100, 200]);
    expect(host.ends).toEqual([]);
    expect(el.classList).not.toContain('swipeable');
  });

  it('does not count a swipe the browser takes over', async () => {
    const { el, host } = await render();
    swipe(el, [0, 60, 120], { end: 'pointercancel' });
    expect(host.ends).toEqual([false]);
  });

  it('does not click what a swipe started on, but a later tap clicks', async () => {
    const { el, host } = await render();
    const button = el.querySelector('button') as HTMLButtonElement;
    swipe(button, [0, 60, 120]);
    button.click(); // the click a browser fires after the finger lifts
    expect(host.clicks).toBe(0);
    swipe(button, [0]); // a tap: down and up in place
    button.click();
    expect(host.clicks).toBe(1);
  });
});
