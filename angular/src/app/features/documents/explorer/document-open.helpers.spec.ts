import { opensInEditor } from './document-open.helpers';

/** Where a document of the list opens: the editor registered for its type, the viewer when there is none. */
describe('opensInEditor', () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const DOTX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const DDOC = 'application/x-coolms-document+json';
    const registered = new Set([DOCX, DOTX, XLSX, DDOC]);
    const hasEditor = (mime: string | null): boolean => mime !== null && registered.has(mime);
    const none = (): boolean => false;

    it('opens a Word document and a Word template in the editor registered for them', () => {
        expect(opensInEditor({ mimeType: DOCX }, hasEditor)).toBe(true);
        expect(opensInEditor({ mimeType: DOTX }, hasEditor)).toBe(true);
    });

    it('opens a native document and a spreadsheet in their editors, as the File System does', () => {
        expect(opensInEditor({ mimeType: DDOC }, hasEditor)).toBe(true);
        expect(opensInEditor({ mimeType: XLSX }, hasEditor)).toBe(true);
    });

    it('shows a file in the viewer when no editor is registered for its type', () => {
        expect(opensInEditor({ mimeType: DOCX }, none)).toBe(false);
        expect(opensInEditor({ mimeType: 'application/pdf' }, hasEditor)).toBe(false);
        expect(opensInEditor({ mimeType: null }, hasEditor)).toBe(false);
    });
});
