import { Component, ElementRef, viewChild } from '@angular/core';

/**
 * How to install on an iPhone or iPad, where Safari has no install dialog a page can open:
 * Share, then "Add to Home Screen". A native modal <dialog>: Esc, focus trap, backdrop.
 */
@Component({
  selector: 'la-install-help',
  templateUrl: './install-help.html',
  styleUrl: './install-help.scss',
})
export class InstallHelp {
  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
  }
}
