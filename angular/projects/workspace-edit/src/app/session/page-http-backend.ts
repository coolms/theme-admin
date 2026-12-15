import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpResponse, type HttpEvent, type HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
    AUDIENCE_NOT_GRANTED,
    AUDIENCE_REQUIRED,
    WRONG_INTERFACE,
    problemType,
    type Authorized,
    type Session,
} from '@coolms/ui-client';
import { PASSWORD_CHANGE_REQUIRED, WrongInterfaceError } from './page-api';

/** What the backend's fetch answers: the status, the headers and the body as the request asked for it. */
export interface RawAnswer {
    readonly status: number;
    readonly statusText: string;
    readonly headers: Headers;
    readonly body: unknown;
}

export type RawFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * The editors hosted in the page call the API through Angular's HttpClient, as they do in the admin. Here every such
 * call goes as Workspace's signed-in person: the session's token on it, a 401 refreshed once and repeated by the
 * session, the audience and password answers handled as the page's own calls handle them, and a call the application
 * may not make refused. Bodies go as the editor gave them (JSON, text, a file) and come back as it asked (JSON, text,
 * a blob), so an editor needs nothing of its own to run here.
 */
export class PageHttpBackend extends HttpBackend {
    constructor(
        private readonly session: Session,
        private readonly fetchFn: RawFetch,
        private readonly origin: string,
    ) {
        super();
    }

    handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
        return new Observable<HttpEvent<unknown>>((observer) => {
            let done = false;
            this.call(req).then(
                (answer) => {
                    if (done) return;
                    const headers = new HttpHeaders(Object.fromEntries(answer.headers.entries()));
                    const url = req.urlWithParams;
                    if (answer.status >= 200 && answer.status < 300) {
                        observer.next(new HttpResponse({ body: answer.body, headers, status: answer.status, statusText: answer.statusText, url }));
                        observer.complete();
                    } else {
                        observer.error(new HttpErrorResponse({ error: answer.body, headers, status: answer.status, statusText: answer.statusText, url }));
                    }
                },
                (err: unknown) => {
                    if (!done) observer.error(err instanceof HttpErrorResponse ? err : new HttpErrorResponse({ error: err, status: 0, url: req.urlWithParams }));
                },
            );
            return () => {
                done = true;
            };
        });
    }

    /** The URL as the page reaches it: a path of this origin, or an absolute URL that must be this origin's. */
    private target(url: string): { full: string; path: string } {
        const parsed = new URL(url, this.origin);
        if (parsed.origin !== new URL(this.origin).origin) {
            throw new WrongInterfaceError(url);
        }
        return { full: parsed.href, path: parsed.pathname + parsed.search };
    }

    private async call(req: HttpRequest<unknown>): Promise<RawAnswer> {
        const { full, path } = this.target(req.urlWithParams);
        const body = req.serializeBody();
        const contentType = req.detectContentTypeHeader();
        return this.session.run(async (accessToken): Promise<Authorized<RawAnswer>> => {
            const headers = new Headers();
            for (const name of req.headers.keys()) {
                for (const value of req.headers.getAll(name) ?? []) headers.append(name, value);
            }
            if (!headers.has('Accept')) headers.set('Accept', 'application/json, text/plain, */*');
            if (body !== null && contentType !== null && !headers.has('Content-Type')) headers.set('Content-Type', contentType);
            headers.set('Authorization', `Bearer ${accessToken}`);
            const response = await this.fetchFn(full, {
                method: req.method,
                headers,
                ...(body === null ? {} : { body: body as BodyInit }),
                credentials: req.withCredentials ? 'include' : 'same-origin',
            });
            const answer = await this.read(response, req.responseType);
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

    /** The body as the request asked for it; a refusal's problem JSON is read as JSON whatever was asked. */
    private async read(response: Response, responseType: HttpRequest<unknown>['responseType']): Promise<RawAnswer> {
        const base = { status: response.status, statusText: response.statusText, headers: response.headers };
        const ok = response.status >= 200 && response.status < 300;
        if (ok && responseType === 'blob') return { ...base, body: await response.blob() };
        if (ok && responseType === 'arraybuffer') return { ...base, body: await response.arrayBuffer() };
        const text = await response.text();
        if (ok && responseType === 'text') return { ...base, body: text };
        if (text === '') return { ...base, body: null };
        try {
            return { ...base, body: JSON.parse(text) as unknown };
        } catch {
            return { ...base, body: text };
        }
    }
}
