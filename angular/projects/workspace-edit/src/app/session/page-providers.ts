import { HttpBackend, provideHttpClient, withInterceptors } from '@angular/common/http';
import { InjectionToken, type EnvironmentProviders, type Provider } from '@angular/core';
import { provideStore } from '@ngxs/store';
import { AppConfigState } from '@coolms/core-angular';
import { provideEditorPlaces } from '@coolms/ui-angular';
import type { Session } from '@coolms/ui-client';
import { pageSession, type FetchLike } from './page-api';
import { PageHttpBackend } from './page-http-backend';
import { followsTheRead } from './unreadable-file';
import { providePageDocumentEditor } from '../editors/page-editor-profiles';

/** The page's one session: Workspace's sign-in, shared by the page's own calls and its editors' HttpClient calls. */
export const PAGE_SESSION = new InjectionToken<Session>('PAGE_SESSION');

/** The page's fetch, for the calls it makes itself. */
export const PAGE_FETCH = new InjectionToken<FetchLike>('PAGE_FETCH');

/**
 * What the page runs on: one session for everything it calls, HttpClient sent through it (so a hosted editor's calls go
 * as Workspace's person), and the store the editors read their addresses from, set once the manifest is read.
 */
export function providePage(fetchFn: typeof fetch, origin: string): Array<Provider | EnvironmentProviders> {
    const pageFetch = fetchFn as unknown as FetchLike;
    const session = pageSession(pageFetch, origin);
    return [
        { provide: PAGE_SESSION, useValue: session },
        { provide: PAGE_FETCH, useValue: pageFetch },
        provideHttpClient(withInterceptors([followsTheRead])),
        { provide: HttpBackend, useValue: new PageHttpBackend(session, fetchFn, origin) },
        // Read without code made from text, which the page's policy refuses.
        provideStore([AppConfigState], { compatibility: { strictContentSecurityPolicy: true } }),
        ...providePageDocumentEditor(),
        // A file opens where the person left it.
        provideEditorPlaces(() => () => session.accessToken()),
    ];
}
