import { kindsThatOpenHere, opensHere } from './opens-here';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Every kind the server can offer, by the editor it names, walked to where it opens in the admin. */
describe('a kind is offered only if it opens where it is made', () => {
    const kind = (editor: string | null, viewer: string | null = null) => ({ opensWith: { editor, viewer } });
    const registered = new Set([DOCX, XLSX, 'text/plain']);
    const admin = (mime: string | null): boolean => mime !== null && registered.has(mime);

    it('a Word document, a spreadsheet, plain text and an image open here', () => {
        expect(opensHere(kind('word'), admin)).toBe(true);
        expect(opensHere(kind('spreadsheet'), admin)).toBe(true);
        expect(opensHere(kind('code'), admin)).toBe(true);
        expect(opensHere(kind('image'), admin)).toBe(true);
    });

    it('a kind whose editor is not installed here is not offered, even with a viewer', () => {
        const noWord = (mime: string | null): boolean => mime !== DOCX && admin(mime);
        expect(opensHere(kind('word'), noWord)).toBe(false);
        expect(opensHere(kind('presentation', 'pptx'), admin)).toBe(false);
        expect(opensHere(kind(null, 'pdf'), admin)).toBe(false);
    });

    it('the list keeps the order the server gave, without the kinds that would open nowhere', () => {
        const kinds = [kind('word'), kind('presentation'), kind('spreadsheet'), kind(null)];
        expect(kindsThatOpenHere(kinds, admin)).toEqual([kind('word'), kind('spreadsheet')]);
    });
});
