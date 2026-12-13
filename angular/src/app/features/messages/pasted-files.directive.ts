import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';
import { pastedFiles } from '@coolms/ui-client';

/**
 * Takes a paste that carries files (a screenshot, an image or a file copied elsewhere) before the field inside sees
 * it, and hands the files on to be attached; a paste of text reaches the field as ever. It listens in the capture
 * phase on the element it sits on, so the editor inside never inserts the image or its name. Which files a paste
 * carries is @coolms/ui-client's paste core, the same in every interface.
 *
 *   <div class="composer" (msgPastedFiles)="attach($event)"> <coolms-editor ... /> </div>
 */
@Directive({ selector: '[msgPastedFiles]', standalone: true })
export class PastedFilesDirective {
    /** The files a paste carried, in order. */
    readonly msgPastedFiles = output<File[]>();

    constructor() {
        const host = inject(ElementRef).nativeElement as HTMLElement;
        const take = (event: ClipboardEvent): void => {
            const files = pastedFiles<File>(event.clipboardData);
            if (files.length === 0) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            this.msgPastedFiles.emit(files);
        };
        host.addEventListener('paste', take, true);
        inject(DestroyRef).onDestroy(() => host.removeEventListener('paste', take, true));
    }
}
