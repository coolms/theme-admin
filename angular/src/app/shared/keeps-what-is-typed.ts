import { DestroyRef, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { DialogRef } from '@angular/cdk/dialog';
import { exhaustMap, filter, merge, tap } from 'rxjs';
import { ConfirmDialogService, UnsavedChangesService } from '@coolms/ui-angular';

/**
 * For the window of a form: once something was typed or chosen in it, Escape and a click beside it ask before they
 * close it, and so do leaving the page and closing the tab. Its own Cancel and Close are meant, and stay as they are.
 * Until then, and for a window that already says how it closes, nothing changes. Gives back the window it was given,
 * so a form takes it on where it injects its window.
 */
export function keepsWhatIsTyped<R, C>(ref: DialogRef<R, C>): DialogRef<R, C> {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    const unsaved = inject(UnsavedChangesService);
    const confirm = inject(ConfirmDialogService);

    const typed = (): void => {
        host.removeEventListener('input', typed);
        host.removeEventListener('change', typed);
        if (ref.disableClose) return;
        ref.disableClose = true;
        destroyRef.onDestroy(unsaved.watch(ref, () => true));
        merge(
            ref.backdropClick,
            ref.keydownEvents.pipe(filter(event => event.key === 'Escape' && !event.defaultPrevented)),
        ).pipe(
            tap(event => event.preventDefault()),
            exhaustMap(() => confirm.confirmDiscard()),
            filter(Boolean),
            takeUntilDestroyed(destroyRef),
        ).subscribe(() => ref.close());
    };
    host.addEventListener('input', typed);
    host.addEventListener('change', typed);
    return ref;
}
