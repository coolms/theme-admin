import { NO_EDITOR, openEditor, READ_ONLY } from '@coolms/ui-client';
import { factsOf, factsPath, NO_PAGE_EDITORS, type PageEditors } from './file-facts';

const answer = (status: number, body: unknown) => ({ status, headers: { get: () => null }, body });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const WITH_DOCUMENT: PageEditors = { editorFor: (m) => (m === DOCX ? 'document' : null), viewerFor: () => null };

/**
 * The editors page opens a file from what the server answers for its node: its name, the rights the server gave, the
 * version its bytes are at, and what opens it among the page's own editors; a refusal keeps the server's sentence.
 */
describe('the editors page reads a file\'s facts', () => {
    it('asks for the node by its path, the path escaped', () => {
        expect(factsPath('/home/u/Offer 1.docx')).toBe('/api/v1/vfs/files?path=%2Fhome%2Fu%2FOffer%201.docx');
    });

    it('the name, the rights the server gave, the version, and what opens it here', () => {
        const node = {
            name: 'Offer.docx', path: '/home/u/Offer.docx', mimeType: DOCX, contentHash: 'h1',
            permissions: { read: true, write: false, execute: false },
        };
        const read = factsOf('/home/u/Offer.docx', answer(200, node), WITH_DOCUMENT);
        // The node is kept as the server gave it: a kit editor is drawn with it.
        expect(read).toEqual({
            kind: 'facts', mimeType: DOCX, node,
            facts: {
                path: '/home/u/Offer.docx', name: 'Offer.docx', rights: { read: true, write: false },
                opensWith: { editor: 'document', viewer: null }, version: 'h1',
            },
        });
        if (read.kind === 'facts') expect(openEditor(read.facts)).toMatchObject({ mode: 'view', reason: READ_ONLY });
    });

    it('rights the answer does not state are none; a kind the page has no editor for opens with nothing, said so', () => {
        const read = factsOf('/home/u/a.bin', answer(200, { name: 'a.bin', mimeType: 'application/octet-stream' }), NO_PAGE_EDITORS);
        expect(read.kind).toBe('facts');
        if (read.kind === 'facts') {
            expect(read.facts.rights).toEqual({ read: false, write: false });
            expect(openEditor({ ...read.facts, rights: { read: true, write: true } })).toMatchObject({ mode: 'refused', reason: NO_EDITOR });
        }
    });

    it('a refused read keeps the server\'s sentence; without one, none', () => {
        expect(factsOf('/x', answer(403, { detail: 'You cannot read this file.' }), NO_PAGE_EDITORS))
            .toEqual({ kind: 'refused', status: 403, sentence: 'You cannot read this file.' });
        expect(factsOf('/x', answer(404, null), NO_PAGE_EDITORS)).toEqual({ kind: 'refused', status: 404, sentence: null });
    });
});
