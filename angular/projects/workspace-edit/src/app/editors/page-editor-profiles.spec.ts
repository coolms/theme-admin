import type { EditorToolbarNodeManifest } from '@coolms/editor-angular';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { CoolmsEditorComponent } from '@coolms/editor-angular';
import { SetAppConfig } from '@coolms/core-angular';
import { kitConfigOf } from '../session/editors-config';
import { providePage } from '../session/page-providers';
import { DOCUMENT_PROFILE, WORD_PROFILE, documentProfileFor, lacksDocumentEditor, pageProfile } from './page-editor-profiles';

describe('an editor profile on the page', () => {
    const button = (id: string, actionType: string, extensions: string[]): EditorToolbarNodeManifest =>
        ({ id, actionType, extensions, group: 'format', priority: 1, icon: '', label: id, actionParams: {}, stateKeys: [], shortcut: null }) as unknown as EditorToolbarNodeManifest;
    const PROFILE = { allowedWidgets: ['*'], contributors: [
        button('bold', 'tiptap.toggleMark', ['bold']),
        button('link', 'editor.openLinkPicker', ['link']),
        button('field', 'formField.upsert', ['formField']),
        button('media', 'media.openPicker', ['mediaWidget']),
        button('table', 'table.insert', ['table', 'tableRow']),
    ] };
    const here = new Set(['tiptap.toggleMark', 'editor.openLinkDialog', 'formField.upsert', 'table.insert']);

    it('shows the buttons the page can run, the link through the editor\'s own dialog', () => {
        const page = pageProfile(PROFILE, (a) => here.has(a));
        expect(page.contributors.map((c) => [c.id, c.actionType])).toEqual([['bold', 'tiptap.toggleMark'], ['link', 'editor.openLinkDialog'], ['table', 'table.insert']]);
    });

    it('loses no part of a document with a button it leaves out', () => {
        const all = (p: { contributors: ReadonlyArray<{ extensions: ReadonlyArray<string> }> }) => new Set(p.contributors.flatMap((c) => [...c.extensions]));
        expect(all(pageProfile(PROFILE, (a) => here.has(a)))).toEqual(all(PROFILE));
    });

    const VFS = { fileContentUrl: '/api/v1/vfs/files/content?path={path}', binaryWriteUrl: '/api/v1/vfs/files/binary' };
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    it('without it a document is not opened, a workbook and text are', () => {
        const none = { apiBase: '/api/v1', vfs: VFS };
        expect([lacksDocumentEditor(DOCX, none), lacksDocumentEditor(DOCX, null), lacksDocumentEditor(DOCX, { ...none, profiles: { [WORD_PROFILE]: PROFILE } })]).toEqual([true, true, false]);
        expect([lacksDocumentEditor('text/plain', none), lacksDocumentEditor('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', none)]).toEqual([false, false]);
    });

    it('opens a Word file with Word\'s tools and a template with the document builder\'s', () => {
        const none = { apiBase: '/api/v1', vfs: VFS };
        expect(documentProfileFor(DOCX)).toBe(WORD_PROFILE);
        expect(documentProfileFor('text/x-dtmpl')).toBe(DOCUMENT_PROFILE);
        // A Word file is not opened with the builder's tools when the manifest has no Word profile.
        expect(lacksDocumentEditor(DOCX, { ...none, profiles: { [DOCUMENT_PROFILE]: PROFILE } })).toBe(true);
    });

    it('with what the page provides, the document editor draws its toolbar and keeps a table it is given', async () => {
        TestBed.configureTestingModule({
            imports: [CoolmsEditorComponent],
            providers: providePage((async () => new Response(null, { status: 404 })) as typeof fetch, 'https://example.test'),
        });
        const contributors = [...PROFILE.contributors.slice(0, 4), button('table', 'table.insert', ['table', 'tableRow', 'tableHeader', 'tableCell'])];
        TestBed.inject(Store).dispatch(new SetAppConfig(kitConfigOf({ apiBase: '/api/v1', vfs: VFS, profiles: { [DOCUMENT_PROFILE]: { ...PROFILE, contributors } } })));
        const fixture = TestBed.createComponent(CoolmsEditorComponent);
        fixture.componentRef.setInput('profile', DOCUMENT_PROFILE);
        fixture.componentInstance.content.set('<table><tbody><tr><td><p><strong>Kept</strong></p></td></tr></tbody></table>');
        fixture.detectChanges();
        const here = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => expect(here.querySelector('.ProseMirror table strong')?.textContent).toBe('Kept'));
        fixture.destroy();
    });
});
