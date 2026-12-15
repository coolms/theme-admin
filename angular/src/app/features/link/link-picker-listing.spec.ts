import { pickerListing } from './link-picker-listing';

const node = (name: string, type: string, isHidden = false): { name: string; type: string; isHidden: boolean } => ({ name, type, isHidden });

describe('the link picker lists a folder', () => {
    it("keeps a hidden folder (a person's published files), folders first, then by name", () => {
        const listed = pickerListing([node('notes.txt', 'file'), node('public', 'directory', true), node('documents', 'directory')]);
        expect(listed.map(n => n.name)).toEqual(['documents', 'public', 'notes.txt']);
        expect(listed.find(n => n.name === 'public')?.isHidden).toBe(true);
    });

    it('leaves out names starting with a dot', () => {
        const listed = pickerListing([node('.config', 'directory', true), node('.env', 'file'), node('pages', 'directory', true)]);
        expect(listed.map(n => n.name)).toEqual(['pages']);
    });
});
