import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { DialogRef } from '@angular/cdk/dialog';
import { filter, merge } from 'rxjs';
import { UnsavedChangesService } from '@coolms/ui-angular';

/** The parts of a dialog this needs. */
type Closing = Pick<DialogRef<unknown, unknown>, 'backdropClick' | 'keydownEvents' | 'disableClose'>;

/**
 * For a dialog that holds unsaved work: Escape and a click beside it do what its own Close does, which asks first. A
 * dialog closes itself on both unless told not to, and what was typed goes with it. Leaving the page and closing the
 * tab ask as well, for as long as the dialog is open. To be called while its component is made.
 */
export function closesAsItsClose(ref: Closing, close: () => void, dirty: () => boolean): void {
    const destroyRef = inject(DestroyRef);
    ref.disableClose = true;
    merge(
        ref.backdropClick,
        // One that a list or a menu inside took for itself is not for the dialog.
        ref.keydownEvents.pipe(filter(event => event.key === 'Escape' && !event.defaultPrevented)),
    ).pipe(takeUntilDestroyed(destroyRef)).subscribe(event => {
        event.preventDefault();
        close();
    });
    destroyRef.onDestroy(inject(UnsavedChangesService).watch(ref, dirty));
}
