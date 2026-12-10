import { badgeOf, fileKindsOf, kindIconClass, templateBadgeOf } from './file-kinds';

/** The theme config's file-kind table, read once: a kind's icon and badge come from it, never from a name. */
describe('fileKindsOf -- the theme config\'s file-kind table', () => {
    const manifest = {
        fileKinds: {
            version: '3',
            kinds: [
                { id: 'word', label: 'Word document', icon: 'file-word', badge: null, badgeLabel: null },
                { id: 'document-template', label: 'Document template', icon: 'file-template', badge: 'template', badgeLabel: 'Template' },
                { id: 'half', label: 'No words', icon: 'file-earmark', badge: 'template', badgeLabel: '' },
                { label: 'no id' },
                'not a row',
            ],
        },
    };

    it('reads the rows by id, skipping what is not a row', () => {
        const kinds = fileKindsOf(manifest);
        expect([...kinds.keys()]).toEqual(['word', 'document-template', 'half']);
        expect(kinds.get('word')?.label).toBe('Word document');
    });

    it('a kind\'s badge is its id with its words; none without words or without a badge', () => {
        const kinds = fileKindsOf(manifest);
        expect(badgeOf(kinds, 'document-template')).toEqual({ id: 'template', label: 'Template' });
        expect(badgeOf(kinds, 'word')).toBeNull();
        expect(badgeOf(kinds, 'half')).withContext('a badge is never drawn without its words').toBeNull();
        expect(badgeOf(kinds, 'unknown')).toBeNull();
        expect(badgeOf(kinds, null)).toBeNull();
    });

    it('the template badge comes from the catalogue, and is absent from an answer without it', () => {
        expect(templateBadgeOf(fileKindsOf(manifest))).toEqual({ id: 'template', label: 'Template' });
        expect(templateBadgeOf(fileKindsOf({ fileKinds: { kinds: [{ id: 'word', icon: 'file-word' }] } }))).toBeNull();
        expect(templateBadgeOf(fileKindsOf(null))).toBeNull();
    });

    it('a kind\'s icon as a Bootstrap class, the plain file icon otherwise', () => {
        const kinds = fileKindsOf(manifest);
        expect(kindIconClass(kinds, 'word')).toBe('bi-file-word');
        expect(kindIconClass(kinds, 'unknown')).toBe('bi-file-earmark');
        expect(kindIconClass(fileKindsOf({ fileKinds: { kinds: [{ id: 'x', icon: 'bad icon"' }] } }), 'x')).toBe('bi-file-earmark');
    });
});
