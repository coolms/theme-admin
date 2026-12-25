import { Component, ChangeDetectionStrategy, DestroyRef, DOCUMENT, inject, NgZone } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { keepStrayFilesOut } from './shared/stray-files';

@Component({
    selector: 'coolms-admin-root',
    standalone: true,
    imports: [RouterOutlet],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: '<router-outlet />',
})
export class AppComponent {
    constructor() {
        const view = inject(DOCUMENT).defaultView;
        // Every move of a drag is heard, and none of them changes what is shown.
        if (view !== null) inject(DestroyRef).onDestroy(inject(NgZone).runOutsideAngular(() => keepStrayFilesOut(view)));
    }
}
