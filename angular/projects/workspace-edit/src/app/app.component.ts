import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { parseEditorAddress, type AddressReading } from '@coolms/ui-client';

/** Where the page is served, and its own address under it (Close never comes back here). */
const BASE = '/workspace/';

/**
 * The editors page: reads the file its address names (the editor shell's address, with a safe return). This first
 * version says which file it would open, or why the address names none; the editors come next.
 */
@Component({
    selector: 'we-root',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <main class="we-page">
            @switch (reading().kind) {
                @case ('address') {
                    <p data-test="we-file">{{ fileOf(reading()) }}</p>
                }
                @case ('refused') {
                    <p data-test="we-refused" role="alert">{{ reasonOf(reading()) }}</p>
                }
            }
        </main>
    `,
    styles: [`.we-page { padding: 16px; font-family: system-ui, sans-serif; }`],
})
export class AppComponent {
    /** The page's address as the editor shell reads it, against this origin and its base. */
    protected readonly reading = computed((): AddressReading => {
        const editorPath = new URL(document.baseURI).pathname;
        return parseEditorAddress(location.href, location.origin, BASE, editorPath);
    });

    protected fileOf(r: AddressReading): string {
        return r.kind === 'address' ? r.address.path : '';
    }

    protected reasonOf(r: AddressReading): string {
        return r.kind === 'refused' ? r.reason : '';
    }
}
