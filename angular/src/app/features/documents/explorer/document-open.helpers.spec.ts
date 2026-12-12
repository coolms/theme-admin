import { opensInEditor } from './document-open.helpers';

/** Where a document of the list opens: the page editor for a Word file, the viewer for everything else. */
describe('opensInEditor', () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const DOTX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const registered = new Set([DOCX, DOTX, XLSX, 'application/pdf', 'text/*']);
    const hasEditor = (mime: string | null): boolean => mime !== null && registered.has(mime);
    const none = (): boolean => false;

    it('opens a Word document and a Word template in the editor registered for them', () => {
        expect(opensInEditor({ path: '/docs/Offer.docx', mimeType: DOCX }, hasEditor)).toBe(true);
        expect(opensInEditor({ path: '/docs/Offer letter.DOTX', mimeType: DOTX }, hasEditor)).toBe(true);
    });

    it('shows a Word file in the viewer when no editor is registered for it', () => {
        expect(opensInEditor({ path: '/docs/Offer.docx', mimeType: DOCX }, none)).toBe(false);
    });

    it('shows every other file in the viewer, even one an editor is registered for', () => {
        expect(opensInEditor({ path: '/docs/Budget.xlsx', mimeType: XLSX }, hasEditor)).toBe(false);
        expect(opensInEditor({ path: '/docs/Contract.pdf', mimeType: 'application/pdf' }, hasEditor)).toBe(false);
        expect(opensInEditor({ path: '/docs/notes.docx.txt', mimeType: 'text/plain' }, hasEditor)).toBe(false);
    });
});
