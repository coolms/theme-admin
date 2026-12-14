import { tellFrame } from './frame-messages';

/** The frame is told only when the page is framed, and only to its own origin. */
describe('tellFrame', () => {
    it('tells the parent, to its own origin, only when framed', () => {
        const sent: Array<[unknown, string]> = [];
        const parent = { postMessage: (m: unknown, o: string) => void sent.push([m, o]) };
        const framed = { parent, location: { origin: 'https://example.test' } };
        expect(tellFrame(framed, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(true);
        expect(sent).toEqual([[{ type: 'coolms.editor.ready', path: '/a.txt' }, 'https://example.test']]);

        const standalone = { parent: null as unknown as typeof parent, location: { origin: 'https://example.test' } };
        expect(tellFrame(standalone, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(false);
        const own: { parent: unknown; location: { origin: string } } = { parent: null, location: { origin: 'https://example.test' } };
        own.parent = own;
        expect(tellFrame(own as never, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(false);
        expect(sent).toHaveLength(1);
    });
});
