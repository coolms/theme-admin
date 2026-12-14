import {
    AUDIENCE_NOT_GRANTED,
    AUDIENCE_REQUIRED,
    Session,
    WRONG_INTERFACE,
    problemType,
    refreshOver,
    revocationOver,
    type Answer,
    type Authorized,
    type SessionHttp,
} from '@coolms/ui-client';
import { browserRefreshLock, browserTokenStore } from './browser-session';

/** The problem type of a call refused until the account changes its password, as Workspace's api-client names it. */
export const PASSWORD_CHANGE_REQUIRED = '/errors/password-change-required';

/** A fetch as far as the page uses it. */
export type FetchLike = (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
}) => Promise<{ status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

/** A call the page's own interface may not make (an admin route): refused, the session kept. */
export class WrongInterfaceError extends Error {
    constructor(readonly path: string) {
        super(`${path} is not this application's to call`);
        this.name = 'WrongInterfaceError';
    }
}

async function answerOf(response: Awaited<ReturnType<FetchLike>>): Promise<Answer> {
    const text = await response.text();
    let body: unknown = null;
    if (text !== '') {
        try {
            body = JSON.parse(text);
        } catch {
            body = null;
        }
    }
    return { status: response.status, headers: response.headers, body };
}

/** The session's calls over the page's fetch, on its own origin: JSON in and out. */
export function fetchSessionHttp(fetchFn: FetchLike, origin: string): SessionHttp {
    return {
        async post(path, body, headers) {
            const response = await fetchFn(origin + path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(headers ?? {}) },
                body: JSON.stringify(body),
            });
            return answerOf(response);
        },
    };
}

/**
 * The editors page's session: Workspace's sign-in, from the same store, refreshed under the same lock, so the page and
 * Workspace's tabs share one token pair and never refresh at once.
 */
export function pageSession(fetchFn: FetchLike, origin: string): Session {
    const http = fetchSessionHttp(fetchFn, origin);
    return new Session({
        serverId: origin,
        transport: refreshOver(http),
        store: browserTokenStore,
        revocation: revocationOver(http),
        clock: { now: () => performance.now() },
        refreshLock: browserRefreshLock(),
        // Each tab's monotonic clock starts at its own page: the pair the tabs share is timed on the wall clock.
        sharedClock: { now: () => Date.now() },
    });
}

/**
 * An authorized call of the application's own API. A 401 is refreshed once and repeated by the session; the account
 * no longer allowed in signs the person out and clears the store; tokens older than audience-named sign-ins ask for a
 * sign-in again; a password to change first is said with its form. A call the application may not make (an admin
 * route) is refused with WrongInterfaceError and the session stays. Any other answer is handed back as it came.
 */
export function callApi(
    session: Session,
    fetchFn: FetchLike,
    origin: string,
    method: string,
    path: string,
    body?: unknown,
    headers: Readonly<Record<string, string>> = {},
): Promise<Answer> {
    return session.run(async (accessToken): Promise<Authorized<Answer>> => {
        const response = await fetchFn(origin + path, {
            method,
            headers: {
                Accept: 'application/json',
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...headers,
                Authorization: `Bearer ${accessToken}`,
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const answer = await answerOf(response);
        if (answer.status === 401) return { unauthorized: true };
        if (answer.status === 403) {
            const type = problemType(answer.body);
            if (type === AUDIENCE_NOT_GRANTED) return { unauthorized: false, audienceNotGranted: true };
            if (type === AUDIENCE_REQUIRED) return { unauthorized: false, audienceRequired: true };
            if (type === PASSWORD_CHANGE_REQUIRED) {
                const b = answer.body as { detail?: unknown; form?: unknown };
                return {
                    unauthorized: false,
                    passwordChangeRequired: {
                        detail: typeof b.detail === 'string' ? b.detail : null,
                        form: typeof b.form === 'string' ? b.form : null,
                    },
                };
            }
            if (type === WRONG_INTERFACE) throw new WrongInterfaceError(path);
        }
        return { unauthorized: false, value: answer };
    });
}
