import { browserRefreshLock, browserTokenStore, type Locks } from './browser-session';

/**
 * The editors page shares Workspace's sign-in: its store keeps the token pair and the bare refresh token under the
 * same names and in the same shape as Workspace's web, so each reads what the other saved. The first block is
 * Workspace's own fixture, run on this store unchanged; the second runs Workspace's reader on what this store writes,
 * and this store on what Workspace writes.
 */
describe('the editors page token store -- Workspace\'s fixture', () => {
    beforeEach(() => {
        const items = new Map<string, string>();
        const storage = {
            getItem: (key: string) => items.get(key) ?? null,
            setItem: (key: string, value: string) => void items.set(key, String(value)),
            removeItem: (key: string) => void items.delete(key),
            clear: () => items.clear(),
        };
        Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
    });
    const pair = { refreshToken: 'r1', accessToken: 'a1', validUntil: 1_000 };

    it('a saved pair reads back, and its refresh token is the bare one too', async () => {
        await browserTokenStore.saveShared(pair);
        expect(await browserTokenStore.loadShared()).toEqual(pair);
        expect(await browserTokenStore.load()).toBe('r1');
    });

    it('an older build that saved a bare token since makes the pair stale: no pair', async () => {
        await browserTokenStore.saveShared(pair);
        await browserTokenStore.save('r2');
        expect(await browserTokenStore.loadShared()).toBeNull();
        expect(await browserTokenStore.load()).toBe('r2');
    });

    it('a malformed pair reads as none, never as a pair', async () => {
        window.localStorage.setItem('coolms-workspace.refresh-token', 'r1');
        for (const raw of ['not json', '{}', '{"refreshToken":"r1","accessToken":"a1"}', 'null']) {
            window.localStorage.setItem('coolms-workspace.token-pair', raw);
            expect(await browserTokenStore.loadShared()).toBeNull();
        }
    });

    it("tells of another tab's change to the pair or the bare token, or storage cleared, and of nothing else; stops when told", () => {
        let told = 0;
        const stop = browserTokenStore.watchShared(() => told++);
        const changed = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));
        changed('coolms-workspace.token-pair');
        changed('coolms-workspace.refresh-token');
        changed(null);
        changed('something-else');
        expect(told).toBe(3);
        stop();
        changed('coolms-workspace.token-pair');
        expect(told).toBe(3);
    });

    it('clear removes the pair and the bare token', async () => {
        await browserTokenStore.saveShared(pair);
        await browserTokenStore.clear();
        expect(await browserTokenStore.loadShared()).toBeNull();
        expect(await browserTokenStore.load()).toBeNull();
        expect(window.localStorage.getItem('coolms-workspace.token-pair')).toBeNull();
    });

    // -- Both ways: Workspace's reader on what this store writes, this store on what Workspace writes. ------------------

    /** Workspace's web's reader, as its fixture gives it (web-readPair.ts). */
    function webReadPair(): { refreshToken: string; accessToken: string; validUntil: number } | null {
        try {
            const raw = window.localStorage.getItem('coolms-workspace.token-pair');
            if (raw === null) return null;
            const p = JSON.parse(raw) as { refreshToken?: unknown; accessToken?: unknown; validUntil?: unknown } | null;
            if (typeof p?.refreshToken !== 'string' || typeof p.accessToken !== 'string' || typeof p.validUntil !== 'number') return null;
            if (window.localStorage.getItem('coolms-workspace.refresh-token') !== p.refreshToken) return null;
            return { refreshToken: p.refreshToken, accessToken: p.accessToken, validUntil: p.validUntil };
        } catch {
            return null;
        }
    }

    it('what this store saves, Workspace\'s web reads as the same pair', async () => {
        await browserTokenStore.saveShared(pair);
        expect(webReadPair()).toEqual(pair);
    });

    it('what Workspace\'s web saves (the pair as JSON and the bare token), this store reads as the same pair', async () => {
        window.localStorage.setItem('coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'w1', accessToken: 'wa', validUntil: 2_000 }));
        window.localStorage.setItem('coolms-workspace.refresh-token', 'w1');
        expect(await browserTokenStore.loadShared()).toEqual({ refreshToken: 'w1', accessToken: 'wa', validUntil: 2_000 });
    });
});

describe('the editors page refresh lock -- one refresh at a time with Workspace\'s tabs', () => {
    function fakeLocks(): { locks: Locks; names: string[] } {
        const tails = new Map<string, Promise<unknown>>();
        const names: string[] = [];
        const locks: Locks = {
            request: <T>(name: string, task: () => Promise<T>): Promise<T> => {
                names.push(name);
                const run = (tails.get(name) ?? Promise.resolve()).then(task, task);
                tails.set(name, run.catch(() => undefined));
                return run;
            },
        };
        return { locks, names };
    }
    const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

    it('runs two tasks one after the other under the one name Workspace\'s web takes', async () => {
        const { locks, names } = fakeLocks();
        const lock = browserRefreshLock(locks);
        const order: string[] = [];
        const task = (who: string) => async () => {
            order.push(`${who} in`);
            await later();
            order.push(`${who} out`);
            return who;
        };
        expect(await Promise.all([lock.run(task('first')), lock.run(task('second'))])).toEqual(['first', 'second']);
        expect(order).toEqual(['first in', 'first out', 'second in', 'second out']);
        expect(new Set(names)).toEqual(new Set(['coolms-session-refresh:coolms-workspace.refresh-token']));
    });

    it('a task that fails passes its error on and does not hold the next one back; without Web Locks it runs as it is', async () => {
        const { locks } = fakeLocks();
        const lock = browserRefreshLock(locks);
        const refused = new Error('refused');
        await expect(lock.run(async () => { throw refused; })).rejects.toBe(refused);
        expect(await lock.run(async () => 'next')).toBe('next');
        expect(await browserRefreshLock(undefined).run(async () => 'unlocked')).toBe('unlocked');
    });
});
