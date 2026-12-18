import { DDOC_DOCUMENT_MIME, DOCX_MIME, DOTX_MIME, DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { SHEET_DOCUMENT_MIME, SheetEditorDialogComponent, XLSX_MIME, XLTX_MIME } from '@coolms/sheet-editor-angular';
import { CoolmsImageEditorHostComponent, IMAGE_EDITOR_MIMES } from '@coolms/image-editor-angular';
import { loadKitEditor, PAGE_KIT_EDITORS, pageEditorFor } from './page-kit-editors';

/**
 * The editors page opens a kind a kit owns in that kit's editor (never as raw text), text-like kinds in its own text
 * editor, and nothing else; a kit editor is loaded only when its kind is opened, and the page's lists are the kits' own.
 */
describe('the editors page chooses an editor by MIME type', () => {
    it('opens Word documents and templates in the document editor', () => {
        expect(pageEditorFor(DOCX_MIME)).toBe('hosted');
        expect(pageEditorFor(DOTX_MIME)).toBe('hosted');
    });

    it('opens workbooks and the native spreadsheet kind in the spreadsheet editor, not as text', () => {
        expect(pageEditorFor(XLSX_MIME)).toBe('hosted');
        expect(pageEditorFor(SHEET_DOCUMENT_MIME)).toBe('hosted');
    });

    it('opens a document template written as text in the document editor', () => {
        expect(pageEditorFor('text/x-dtmpl')).toBe('hosted');
    });

    it('opens other text-like kinds in the text editor, and nothing else', () => {
        expect(pageEditorFor('text/plain')).toBe('text');
        expect(pageEditorFor('application/json')).toBe('text');
        expect(pageEditorFor('image/gif')).toBeNull();
        expect(pageEditorFor('')).toBeNull();
        expect(loadKitEditor('text/plain')).toBeNull();
    });

    it('opens a PNG or a JPEG in the image editor, and a kind it cannot write back in nothing', async () => {
        expect(pageEditorFor('image/png')).toBe('hosted');
        expect(pageEditorFor('image/jpeg')).toBe('hosted');
        await expect(loadKitEditor('image/png')).resolves.toBe(CoolmsImageEditorHostComponent);
    });

    it('loads the kit editor a kind opens in', async () => {
        await expect(loadKitEditor(DOCX_MIME)).resolves.toBe(DtmplEditorDialogComponent);
        await expect(loadKitEditor(XLTX_MIME)).resolves.toBe(SheetEditorDialogComponent);
    });

    // The kinds the document kit registers its editor for (provideDtmplEditors), and the admin the spreadsheet for.
    it('lists exactly the kinds the kits register their editors for', () => {
        const kinds = PAGE_KIT_EDITORS.flatMap((kit) => kit.mimes).sort();
        expect(kinds).toEqual(['text/x-dtmpl', DDOC_DOCUMENT_MIME, DOCX_MIME, DOTX_MIME, SHEET_DOCUMENT_MIME, XLSX_MIME, XLTX_MIME,
            ...IMAGE_EDITOR_MIMES].sort());
    });
});
