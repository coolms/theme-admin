import { asksToLeave, modeTeller, tellFrame } from './frame-messages';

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

describe('modeTeller', () => {
    it('writes the mode into the page\'s own address and tells the host, once for each change', () => {
        const sent: unknown[] = [];
        const written: unknown[][] = [];
        const tell = modeTeller({
            parent: { postMessage: (m: unknown) => void sent.push(m) },
            location: { origin: 'https://example.test', pathname: '/workspace/edit/', search: '?path=%2Fa.docx' },
            history: { state: { kept: 1 }, replaceState: (...args) => void written.push(args) },
        });
        tell('edit');
        tell('edit');
        tell('view');
        expect(written).toEqual([[{ kept: 1 }, '', '/workspace/edit/?path=%2Fa.docx#edit'], [{ kept: 1 }, '', '/workspace/edit/?path=%2Fa.docx#view']]);
        expect(sent).toEqual([{ type: 'coolms.editor.mode', mode: 'edit' }, { type: 'coolms.editor.mode', mode: 'view' }]);
    });
});

describe('asksToLeave', () => {
    const parent = { postMessage: () => undefined };
    const win = { parent, location: { origin: 'https://example.test' } };
    const leave = { origin: 'https://example.test', source: parent, data: { type: 'coolms.editor.leave' } };

    it('is the framing window\'s word alone, on the page\'s own origin', () => {
        expect(asksToLeave(leave, win)).toBe(true);
        expect(asksToLeave({ ...leave, origin: 'https://evil.test' }, win)).toBe(false);
        expect(asksToLeave({ ...leave, source: {} }, win)).toBe(false);
        expect(asksToLeave({ ...leave, data: { type: 'coolms.editor.saved', path: '/a' } }, win)).toBe(false);
    });

    it('a page that is not framed is asked by nobody, itself least of all', () => {
        const own: { parent: unknown; location: { origin: string } } = { parent: null, location: { origin: 'https://example.test' } };
        own.parent = own;
        expect(asksToLeave({ ...leave, source: own }, own as never)).toBe(false);
    });
});
