import { Component, input } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DocxViewerComponent } from '@coolms/document-viewer-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { EDITOR_HOST } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { WordPreviewComponent } from './word-preview.component';

@Component({ selector: 'cms-docx-viewer', standalone: true, template: 'drawn by the library' })
class DrawnComponent { readonly url = input(''); readonly profile = input({}); }

/** A Word file for reading: one with floating tables in our own rendering, marked; every other drawn by the library. */
describe('WordPreviewComponent', () => {
    const CONTENT = '/api/v1/document/docx/content?path=%2Fdocs%2Fa.docx';
    const NODE = '/api/v1/vfs/files?path=%2Fdocs%2Fa.docx';
    const ID = '0b1f3c9e-1111-4222-8333-444455556666';
    let http: HttpTestingController;
    let given: { node: { path: string } } | null;
    let readOnly: boolean | null;

    const settle = async (f: ComponentFixture<unknown>): Promise<void> => {
        for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 10)); f.detectChanges(); }
    };
    function open(url = '/api/v1/vfs/files/download?path=%2Fdocs%2Fa.docx'): ComponentFixture<WordPreviewComponent> {
        given = null;
        readOnly = null;
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule, WordPreviewComponent],
            providers: [
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
        TestBed.overrideComponent(WordPreviewComponent, { remove: { imports: [DocxViewerComponent] }, add: { imports: [DrawnComponent] } });
        // The editor itself is its package's to test: here only what it is given.
        TestBed.overrideComponent(DtmplEditorDialogComponent, { set: { template: 'our own rendering', imports: [], styles: [] } });
        TestBed.overrideProvider(EDITOR_HOST, { useValue: null });
        http = TestBed.inject(HttpTestingController);
        const f = TestBed.createComponent(WordPreviewComponent);
        f.componentRef.setInput('url', url);
        f.detectChanges();
        return f;
    }
    const text = (f: ComponentFixture<unknown>): string => (f.nativeElement as HTMLElement).textContent ?? '';

    it('a file without floating tables is drawn by the library, with no mark', async () => {
        const f = open();
        await settle(f);
        http.expectOne(CONTENT).flush({ placed: ['pictures'] });
        await settle(f);
        expect(text(f)).toContain('drawn by the library');
        expect(text(f)).not.toContain('Simplified view');
        http.expectNone(NODE);
    });

    it('a server that does not say, or refuses, leaves the library\'s drawing; so does a file whose path is not known', async () => {
        const silent = open();
        await settle(silent);
        http.expectOne(CONTENT).flush({ sections: [] });
        await settle(silent);
        expect(text(silent)).toContain('drawn by the library');
        TestBed.resetTestingModule();
        const refused = open();
        await settle(refused);
        http.expectOne(CONTENT).flush(null, { status: 403, statusText: 'No' });
        await settle(refused);
        expect(text(refused)).toContain('drawn by the library');
        TestBed.resetTestingModule();
        const unknown = open('/somewhere/else');
        await settle(unknown);
        http.expectNone(() => true);
        expect(text(unknown)).toContain('drawn by the library');
    });

    it('a file named by its id is asked for its path first', async () => {
        const f = open(`/api/v1/document/instances/${ID}/preview`);
        await settle(f);
        http.expectOne(`/api/v1/document/instances/${ID}`).flush({ vfsPath: '/docs/a.docx' });
        await settle(f);
        http.expectOne(CONTENT).flush({ placed: [] });
        await settle(f);
        expect(text(f)).toContain('drawn by the library');
    });

    it('a file with floating tables is our own rendering, read only, under the mark', async () => {
        const f = open();
        await settle(f);
        http.expectOne(CONTENT).flush({ placed: ['tables', 'pictures'] });
        await settle(f);
        http.expectOne(NODE).flush({ id: 'n1', path: '/docs/a.docx', name: 'a.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        for (let i = 0; i < 20 && (f.componentInstance as unknown as { editorInjector(): unknown }).editorInjector() === null; i++) await settle(f);
        const injector = (f.componentInstance as unknown as { editorInjector(): { get(t: unknown): never } }).editorInjector();
        given = injector.get(DIALOG_DATA) as typeof given;
        readOnly = (injector.get(EDITOR_HOST) as unknown as { readOnly(): boolean }).readOnly();
        expect([given!.node.path, readOnly]).toEqual(['/docs/a.docx', true]);
        f.detectChanges();
        expect(text(f)).toContain('Simplified view');
        expect(text(f)).not.toContain('drawn by the library');
        http.match(() => true);
    });
});
