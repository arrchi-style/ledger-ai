import { Component } from '@angular/core';

/** A small turning ring, the size of the text beside it. Decorative: that text says what is going on. */
@Component({
  selector: 'la-spinner',
  templateUrl: './spinner.html',
  styleUrl: './spinner.scss',
  host: { 'aria-hidden': 'true' },
})
export class Spinner {}
