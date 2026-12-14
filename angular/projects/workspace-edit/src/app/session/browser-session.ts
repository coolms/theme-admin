import {
    SESSION_REFRESH_LOCK,
    SESSION_STORAGE_KEYS,
    type RefreshLock,
    type SharedGrant,
    type TokenStore,
} from '@coolms/ui-client';

/** Web Locks as far as the refresh lock uses them. */
export interface Locks {
    request<T>(name: string, task: () => Promise<T>): Promise<T>;
}

const PAIR_KEY = SESSION_STORAGE_KEYS.tokenPair;
const BARE_KEY = SESSION_STORAGE_KEYS.refreshToken;

/**
 * The pair the tabs share, read exactly as Workspace's web reads it: a pair counts only while its refresh token is the
 * bare one (an older build that saved a bare token since makes it stale), and a malformed pair reads as none.
 */
function readPair(): SharedGrant | null {
    try {
        const raw = window.localStorage.getItem(PAIR_KEY);
        if (raw === null) return null;
        const pair = JSON.parse(raw) as Partial<SharedGrant> | null;
        if (typeof pair?.refreshToken !== 'string' || typeof pair.accessToken !== 'string' || typeof pair.validUntil !== 'number') {
            return null;
        }
        if (window.localStorage.getItem(BARE_KEY) !== pair.refreshToken) return null;
        return { refreshToken: pair.refreshToken, accessToken: pair.accessToken, validUntil: pair.validUntil };
    } catch {
        return null;
    }
}

/**
 * The editors page's token store: Workspace's sign-in, under the names ui-client holds for it and in the shape
 * Workspace's web writes, so either reads what the other saved. Saving the pair also saves its refresh token bare,
 * for a build that reads only that; clearing removes both.
 */
export const browserTokenStore: Required<TokenStore> = {
    load: async () => {
        try {
            return window.localStorage.getItem(BARE_KEY);
        } catch {
            return null;
        }
    },
    save: async (refreshToken: string) => {
        window.localStorage.setItem(BARE_KEY, refreshToken);
    },
    clear: async () => {
        window.localStorage.removeItem(PAIR_KEY);
        window.localStorage.removeItem(BARE_KEY);
    },
    loadShared: async () => readPair(),
    saveShared: async (grant: SharedGrant) => {
        const pair = { refreshToken: grant.refreshToken, accessToken: grant.accessToken, validUntil: grant.validUntil };
        window.localStorage.setItem(PAIR_KEY, JSON.stringify(pair));
        window.localStorage.setItem(BARE_KEY, grant.refreshToken);
    },
    watchShared: (listener: () => void) => {
        // Another tab changed the pair or the bare token, or cleared storage (a null key); nothing else is told.
        const onStorage = (event: StorageEvent): void => {
            if (event.key === null || event.key === PAIR_KEY || event.key === BARE_KEY) listener();
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    },
};

/** One refresh at a time across every tab of this origin sharing the sign-in, Workspace's included; as is without Web Locks. */
export function browserRefreshLock(
    locks: Locks | undefined = (navigator as Navigator & { locks?: Locks }).locks,
): RefreshLock {
    return {
        run: <T>(task: () => Promise<T>): Promise<T> => (locks === undefined ? task() : locks.request(SESSION_REFRESH_LOCK, task)),
    };
}
