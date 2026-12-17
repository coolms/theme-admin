import { HttpClient } from '@angular/common/http';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, inject, Injector, input, output, signal, type Type } from '@angular/core';
import { AppConfigState, CmsLoaderComponent } from '@coolms/core-angular';
import { DocxViewerComponent, vfsPathOfUrl, type DocxProfileConfig } from '@coolms/document-viewer-angular';
import { EDITOR_HOST, type EditorHost, type VfsNodeDto } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';

/** The mark over a file shown in our own way, its tables in the flow of the text. */
export const SIMPLIFIED = 'Simplified view';

/**
 * A Word file shown for reading. The drawing library keeps no table where the file places it (it knows no position, only
 * a float to the left), so a file with floating tables is shown by our own editor, read only, its tables in the flow of
 * the text, and marked. Every other file is drawn by the library. The server says which it is (`placed`); where it cannot
 * be asked, the library draws.
 */
@Component({
    selector: 'app-word-preview',
    standalone: true,
    imports: [CmsLoaderComponent, DocxViewerComponent, NgComponentOutlet],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @switch (shown()) {
            @case ('asking') { <div class="word-preview__wait"><cms-loader [inline]="true" /><span>Loading preview…</span></div> }
            @case ('drawn') {
                <cms-docx-viewer [url]="url()" [profile]="profile()" (loaded)="loaded.emit()" (errorEvent)="errorEvent.emit($event)" />
            }
            @case ('simplified') {
                <p class="word-preview__mark" role="status" data-test="word-preview-simplified"
                   title="Floating tables are shown in the flow of the text.">{{ mark }}</p>
                <div class="word-preview__page">
                    @if (editor(); as type) { <ng-container *ngComponentOutlet="type; injector: editorInjector()!" /> }
                </div>
            }
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; min-height: 0; }
        cms-docx-viewer { flex: 1; }
        .word-preview__wait { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 24px; color: var(--cms-text-muted); }
        .word-preview__mark { margin: 0; padding: 6px 16px; font-size: .8125rem; color: var(--cms-text); background: var(--cms-info-subtle); border-bottom: 1px solid var(--cms-info-subtle-border); }
        .word-preview__page { flex: 1; min-height: 0; }
        /* The file is read here: what stands around the page for editing is left out. */
        .word-preview__page ::ng-deep :is(.dtmpl-editor-dialog__header, .dtmpl-editor-dialog__footer, app-ddoc-footnotes-panel, [data-test='docx-losses'], [data-test='docx-placed']) { display: none; }
    `],
})
export class WordPreviewComponent {
    readonly url = input.required<string>();
    readonly profile = input<DocxProfileConfig>({});
    readonly loaded = output<void>();
    readonly errorEvent = output<Error>();

    protected readonly mark = SIMPLIFIED;
    protected readonly shown = signal<'asking' | 'drawn' | 'simplified'>('asking');
    protected readonly editor = signal<Type<unknown> | null>(null);
    protected readonly editorInjector = signal<Injector | null>(null);

    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly injector = inject(Injector);

    /** The editor's host while a file is read: nothing is edited, so nothing is told. */
    private readonly host: EditorHost = {
        readOnly: signal(true).asReadonly(),
        changed: () => undefined,
        refused: () => undefined,
        register: () => undefined,
        offer: () => undefined,
    };

    constructor() {
        effect((onCleanup) => {
            const url = this.url();
            let over = false;
            onCleanup(() => { over = true; });
            this.shown.set('asking');
            void this.decide(url).then(simplified => {
                if (!over) this.shown.set(simplified ? 'simplified' : 'drawn');
                if (!over && simplified) this.loaded.emit();
            });
        });
    }

    /** Whether the file is shown in our own way; the editor is ready then. */
    private async decide(url: string): Promise<boolean> {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        try {
            const path = vfsPathOfUrl(url) ?? await this.pathById(base, url);
            if (path === null || !/\.(docx|dotx)$/i.test(path)) return false;
            const at = encodeURIComponent(path);
            const read = await firstValueFrom(this.http.get<{ placed?: unknown }>(`${base}/document/docx/content?path=${at}`));
            if (!Array.isArray(read?.placed) || !read.placed.includes('tables')) return false;
            const node = await firstValueFrom(this.http.get<VfsNodeDto>(`${base}/vfs/files?path=${at}`, { headers: { Accept: 'application/ld+json' } }));
            const { DtmplEditorDialogComponent } = await import('@coolms/dtmpl-angular');
            this.editorInjector.set(Injector.create({
                parent: this.injector,
                providers: [{ provide: DIALOG_DATA, useValue: { node } }, { provide: EDITOR_HOST, useValue: this.host }],
            }));
            this.editor.set(DtmplEditorDialogComponent);
            return true;
        } catch {
            return false;
        }
    }

    /** The path of the document an address names by its id, as the server says it; null where it names none. */
    private async pathById(base: string, url: string): Promise<string | null> {
        const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(url)?.[0];
        if (id === undefined) return null;
        const made = await firstValueFrom(this.http.get<{ vfsPath?: unknown }>(`${base}/document/instances/${id}`));
        return typeof made?.vfsPath === 'string' ? made.vfsPath : null;
    }
}
