import { Component, input } from '@angular/core';
import { Spinner } from '../spinner/spinner';

/**
 * Says what a long request is doing, floating over the page: seen wherever the page is scrolled,
 * and nothing moves when it comes and goes. Keep it in the template all the time and pass null
 * when idle: screen readers announce only changes inside a live region that is already there.
 */
@Component({
  selector: 'la-busy-indicator',
  templateUrl: './busy-indicator.html',
  styleUrl: './busy-indicator.scss',
  imports: [Spinner],
  host: { role: 'status' },
})
export class BusyIndicator {
  /** What is going on, or null when nothing is. */
  readonly label = input.required<string | null>();
}
