import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { pageSession, WrongInterfaceError, type FetchLike } from './page-api';
import { PageHttpBackend, type RawFetch } from './page-http-backend';

const ORIGIN = 'https://example.test';

/**
 * An editor hosted in the page calls the API through HttpClient, as in the admin, and every call goes as Workspace's
 * signed-in person: the token on it, a 401 refreshed and repeated, the body sent as the editor gave it and read as it
 * asked, a refusal handed back with its problem, and a call to another origin refused.
 */
describe('the editors page sends its editors\' HttpClient calls as Workspace\'s person', () => {
    let items: Map<string, string>;
    let sent: Array<{ url: string; method: string; headers: Headers; body: unknown }>;

    beforeEach(() => {
        items = new Map();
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
        items.set('coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 }));
        items.set('coolms-workspace.refresh-token', 'r1');
    });

    /** The session's own refresh call, answered with a new pair. */
    const refreshFetch: FetchLike = async () => ({
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify({ accessToken: 'a2', refreshToken: 'r2', expires_in: 900 }),
    });

    async function client(answers: Array<() => Response>): Promise<HttpClient> {
        const raw: RawFetch = async (url, init) => {
            sent.push({ url, method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body });
            const next = answers.shift();
            return next !== undefined ? next() : new Response(null, { status: 404 });
        };
        const session = pageSession(refreshFetch, ORIGIN);
        await session.start();
        return new HttpClient(new PageHttpBackend(session, raw, ORIGIN));
    }

    const json = (status: number, body: unknown): (() => Response) =>
        () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

    it('reads JSON with the stored token on the call', async () => {
        const http = await client([json(200, { path: '/a.docx' })]);
        expect(await firstValueFrom(http.get('/api/v1/document/docx/content?path=%2Fa.docx'))).toEqual({ path: '/a.docx' });
        expect(sent[0]!.url).toBe(`${ORIGIN}/api/v1/document/docx/content?path=%2Fa.docx`);
        expect(sent[0]!.headers.get('Authorization')).toBe('Bearer a1');
    });

    it('sends a text body as it is, with its headers, and reads the answer as text when asked', async () => {
        const http = await client([() => new Response('saved', { status: 200 })]);
        const answer = await firstValueFrom(http.put('/api/v1/vfs/content?path=%2Fa.txt', 'line one\nline two', {
            headers: new HttpHeaders({ 'Content-Type': 'text/plain', 'If-Match': '"v1"' }),
            responseType: 'text',
        }));
        expect(answer).toBe('saved');
        expect(sent[0]!.body).toBe('line one\nline two');
        expect(sent[0]!.headers.get('Content-Type')).toBe('text/plain');
        expect(sent[0]!.headers.get('If-Match')).toBe('"v1"');
    });

    it('a 401 is refreshed and the call repeated with the new token', async () => {
        const http = await client([() => new Response(null, { status: 401 }), json(200, { ok: true })]);
        expect(await firstValueFrom(http.get('/api/v1/vfs/files?path=%2Fa'))).toEqual({ ok: true });
        expect(sent.map((s) => s.headers.get('Authorization'))).toEqual(['Bearer a1', 'Bearer a2']);
    });

    it('a refusal comes back as an HttpErrorResponse carrying the problem', async () => {
        const problem = { type: '/errors/document/read-only-placement', detail: 'This document has floating tables.' };
        const http = await client([json(409, problem)]);
        const err = await firstValueFrom(http.put('/api/v1/document/docx/content?path=%2Fa.docx', {})).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(HttpErrorResponse);
        expect((err as HttpErrorResponse).status).toBe(409);
        expect((err as HttpErrorResponse).error).toEqual(problem);
    });

    it('reads a file as a blob when asked', async () => {
        const http = await client([() => new Response(new Blob(['PK']), { status: 200 })]);
        const blob = await firstValueFrom(http.get('/api/v1/vfs/download?path=%2Fa.docx', { responseType: 'blob' }));
        expect(await blob.text()).toBe('PK');
    });

    it('refuses a call to another origin, sending nothing', async () => {
        const http = await client([]);
        const err = await firstValueFrom(http.get('https://elsewhere.test/api/v1/x')).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(HttpErrorResponse);
        expect((err as HttpErrorResponse).error).toBeInstanceOf(WrongInterfaceError);
        expect(sent).toEqual([]);
    });
});
