import { describe, expect, it } from 'vitest';
import { editorTrail } from './editor-trail';

describe('editorTrail', () => {
    it('Home, the section leading to its space, then each folder by its name', () => {
        expect(editorTrail('/workspace/documents/own/Offers%202027/Signed', '/workspace/')).toEqual([
            { label: 'Home', href: '/workspace/' },
            { label: 'Documents', href: '/workspace/documents/own' },
            { label: 'Offers 2027', href: '/workspace/documents/own/Offers%202027' },
            { label: 'Signed', href: '/workspace/documents/own/Offers%202027/Signed' },
        ]);
    });

    it('a file at the top of its space, and one in Drive', () => {
        expect(editorTrail('/workspace/documents/own', '/workspace/').map(c => c.label)).toEqual(['Home', 'Documents']);
        expect(editorTrail('/workspace/drive/personal/docs', '/workspace/')).toEqual([
            { label: 'Home', href: '/workspace/' },
            { label: 'Drive', href: '/workspace/drive/personal' },
            { label: 'docs', href: '/workspace/drive/personal/docs' },
        ]);
    });

    it('a name with a hash or a space reads as written, and keeps its own address', () => {
        expect(editorTrail('/workspace/documents/own/Offer%20%232', '/workspace/').at(-1)).toEqual({ label: 'Offer #2', href: '/workspace/documents/own/Offer%20%232' });
    });

    it('no trail without a folder address, outside the base, or in a section it does not know', () => {
        expect(editorTrail(null, '/workspace/')).toEqual([]);
        expect(editorTrail('/admin/files', '/workspace/')).toEqual([]);
        expect(editorTrail('/workspace/calendar/x', '/workspace/')).toEqual([]);
        expect(editorTrail('/workspace/documents', '/workspace/')).toEqual([]);
    });
});
