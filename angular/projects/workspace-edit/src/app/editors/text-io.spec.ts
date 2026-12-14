import { pageSession, type FetchLike } from '../session/page-api';
import { contentPath, readText, saveText } from './text-io';

const ORIGIN = 'https://example.test';

/**
 * The page reads a text file's content and version as the signed-in person, and saves it over the version it opened
 * (If-Match): a save meanwhile (412) or a deletion meanwhile (404) is a failure, never an overwrite.
 */
describe('the editors page reads and saves a text file', () => {
    let sent: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }>;

    beforeEach(() => {
        const items = new Map<string, string>([
            ['coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 })],
            ['coolms-workspace.refresh-token', 'r1'],
        ]);
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            value: {
                getItem: (k: string) => items.get(k) ?? null,
                setItem: (k: string, v: string) => void items.set(k, String(v)),
                removeItem: (k: string) => void items.delete(k),
                clear: () => items.clear(),
            },
        });
        sent = [];
    });

    function answering(status: number, body: unknown): FetchLike {
        return async (url, init) => {
            sent.push({ url, method: init.method, headers: init.headers, body: init.body });
            return { status, headers: { get: () => null }, text: async () => (body === null ? '' : JSON.stringify(body)) };
        };
    }

    async function session(fetchFn: FetchLike) {
        const s = pageSession(fetchFn, ORIGIN);
        await s.start();
        return s;
    }

    it('reads the content and the version, the path escaped', async () => {
        const f = answering(200, { content: 'hello', contentHash: 'h1' });
        expect(await readText(await session(f), f, ORIGIN, '/notes/a b.txt')).toEqual({ kind: 'read', content: 'hello', version: 'h1' });
        expect(sent[0]!.url).toBe(ORIGIN + contentPath('/notes/a b.txt'));
        expect(contentPath('/notes/a b.txt')).toBe('/api/v1/vfs/files/content?path=%2Fnotes%2Fa%20b.txt');
    });

    it('saves over the version opened, and takes the version written', async () => {
        const f = answering(200, { content: 'hello world', contentHash: 'h2' });
        expect(await saveText(await session(f), f, ORIGIN, '/a.txt', 'hello world', 'h1')).toEqual({ kind: 'saved', version: 'h2' });
        expect(sent[0]).toMatchObject({ method: 'PUT', headers: expect.objectContaining({ 'If-Match': '"h1"', Authorization: 'Bearer a1' }) });
        expect(JSON.parse(sent[0]!.body!)).toEqual({ content: 'hello world' });
    });

    it('saved meanwhile (412) or deleted meanwhile (404) fails, with the server\'s sentence when it gave one', async () => {
        const f412 = answering(412, { detail: 'The file was changed since it was opened.' });
        expect(await saveText(await session(f412), f412, ORIGIN, '/a.txt', 'x', 'h1'))
            .toEqual({ kind: 'failed', status: 412, sentence: 'The file was changed since it was opened.' });
        const f404 = answering(404, null);
        expect(await saveText(await session(f404), f404, ORIGIN, '/a.txt', 'x', 'h1')).toEqual({ kind: 'failed', status: 404, sentence: null });
    });
});
