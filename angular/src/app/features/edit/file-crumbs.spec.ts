import { resolveCrumbs } from '../../shell/breadcrumbs';
import { fileCrumbs } from './file-crumbs';

describe("an open file's breadcrumb", () => {
    const crumbsOf = (base: string, names: string[]): string[] => {
        const named = new Map(fileCrumbs(base, names).map(c => [c.path, { label: c.label }]));
        const segments = [...base.split('/').filter(Boolean), ...names];
        return resolveCrumbs(segments, [], {
            navTitle: p => (p === base ? 'Documents' : undefined),
            named: p => named.get(p),
            pageTitle: null,
        }).map(c => c.label);
    };

    it('reads Home / Documents / folder / file, without the space\'s key', () => {
        expect(crumbsOf('/content/documents', ['personal', 'Walk plans', 'note.docx'])).toEqual(['Home', 'Documents', 'Walk plans', 'note.docx']);
    });

    it('names every folder on the way, each leading to itself, and a file at the space\'s root alone', () => {
        expect(fileCrumbs('/content/documents', ['personal', 'a', 'b', 'c.docx'])).toEqual([
            { path: '/content/documents/personal/a', label: 'a' },
            { path: '/content/documents/personal/a/b', label: 'b' },
            { path: '/content/documents/personal/a/b/c.docx', label: 'c.docx' },
        ]);
        expect(crumbsOf('/content/documents', ['personal', 'note.docx'])).toEqual(['Home', 'Documents', 'note.docx']);
    });
});
