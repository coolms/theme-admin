import { PasswordChangeRequiredError, SessionEndedError } from '@coolms/ui-client';
import { callApi, pageSession, PASSWORD_CHANGE_REQUIRED, WrongInterfaceError, type FetchLike } from './page-api';

const ORIGIN = 'https://example.test';

/**
 * The editors page calls the application's API as Workspace's signed-in person: the stored pair's access token first;
 * a 401 refreshed once (from the shared store, the new pair saved for Workspace's tabs too) and the call repeated; the
 * account no longer allowed in signed out with the store cleared; a call the application may not make refused with the
 * session kept; a password to change first said with its form.
 */
describe('the editors page calls the API with Workspace\'s session', () => {
    let items: Map<string, string>;
    let calls: Array<{ url: string; method: string; auth: string | undefined; body?: string }>;

    beforeEach(() => {
        items = new Map();
        const storage = {
            getItem: (k: string) => items.get(k) ?? null,
            setItem: (k: string, v: string) => void items.set(k, String(v)),
            removeItem: (k: string) => void items.delete(k),
            clear: () => items.clear(),
        };
        Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
        calls = [];
        // Signed in by Workspace: a pair still valid for an hour, on the wall clock the tabs share.
        items.set('coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 }));
        items.set('coolms-workspace.refresh-token', 'r1');
    });

    function fake(answers: Record<string, Array<{ status: number; body?: unknown }>>): FetchLike {
        return async (url, init) => {
            calls.push({ url, method: init.method, auth: init.headers['Authorization'], body: init.body });
            const path = url.slice(ORIGIN.length);
            const next = answers[path]?.shift() ?? { status: 404 };
            return {
                status: next.status,
                headers: { get: () => null },
                text: async () => (next.body === undefined ? '' : JSON.stringify(next.body)),
            };
        };
    }

    it('calls with the access token Workspace stored, and hands the answer back', async () => {
        const fetchFn = fake({ '/api/v1/vfs/files?path=/a.txt': [{ status: 200, body: { path: '/a.txt' } }] });
        const session = pageSession(fetchFn, ORIGIN);
        await session.start();
        const answer = await callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/vfs/files?path=/a.txt');
        expect(answer.status).toBe(200);
        expect(calls).toEqual([{ url: `${ORIGIN}/api/v1/vfs/files?path=/a.txt`, method: 'GET', auth: 'Bearer a1', body: undefined }]);
    });

    it('a 401 is refreshed once with the stored refresh token, the call repeated, the new pair kept for Workspace too', async () => {
        const fetchFn = fake({
            '/api/v1/vfs/files?path=/a.txt': [{ status: 401 }, { status: 200, body: {} }],
            '/api/v1/auth/refresh': [{ status: 200, body: { accessToken: 'a2', refreshToken: 'r2', expires_in: 900 } }],
        });
        const session = pageSession(fetchFn, ORIGIN);
        await session.start();
        expect((await callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/vfs/files?path=/a.txt')).status).toBe(200);
        expect(calls.map((c) => [c.url.slice(ORIGIN.length), c.auth])).toEqual([
            ['/api/v1/vfs/files?path=/a.txt', 'Bearer a1'],
            ['/api/v1/auth/refresh', undefined],
            ['/api/v1/vfs/files?path=/a.txt', 'Bearer a2'],
        ]);
        expect(JSON.parse(calls[1]!.body!)).toEqual({ refreshToken: 'r1' });
        expect(items.get('coolms-workspace.refresh-token')).toBe('r2');
        expect(JSON.parse(items.get('coolms-workspace.token-pair')!)).toEqual(expect.objectContaining({ accessToken: 'a2', refreshToken: 'r2' }));
    });

    it('the account no longer allowed in: signed out, the store cleared', async () => {
        const fetchFn = fake({ '/api/v1/vfs/files?path=/a.txt': [{ status: 403, body: { type: '/errors/identity/audience-not-granted' } }] });
        const session = pageSession(fetchFn, ORIGIN);
        await session.start();
        await expect(callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/vfs/files?path=/a.txt')).rejects.toBeInstanceOf(SessionEndedError);
        expect(items.has('coolms-workspace.token-pair')).toBe(false);
        expect(items.has('coolms-workspace.refresh-token')).toBe(false);
    });

    it('a call the application may not make is refused, and the session and the store stay', async () => {
        const fetchFn = fake({ '/api/v1/admin/thing': [{ status: 403, body: { type: '/errors/identity/wrong-interface' } }] });
        const session = pageSession(fetchFn, ORIGIN);
        await session.start();
        await expect(callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/admin/thing')).rejects.toBeInstanceOf(WrongInterfaceError);
        expect(session.status()).toEqual(expect.objectContaining({ status: 'signed-in' }));
        expect(items.get('coolms-workspace.refresh-token')).toBe('r1');
    });

    it('a password to change first is said with its form; another refusal comes back as it came', async () => {
        const fetchFn = fake({
            '/api/v1/a': [{ status: 403, body: { type: PASSWORD_CHANGE_REQUIRED, detail: 'Change your password first.', form: 'identity:password' } }],
            '/api/v1/b': [{ status: 403, body: { type: '/errors/forbidden', detail: 'No.' } }],
        });
        const session = pageSession(fetchFn, ORIGIN);
        await session.start();
        await expect(callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/a')).rejects.toBeInstanceOf(PasswordChangeRequiredError);
        expect((await callApi(session, fetchFn, ORIGIN, 'GET', '/api/v1/b')).status).toBe(403);
    });
});
