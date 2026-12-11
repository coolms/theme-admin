import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, lastValueFrom, of, throwError } from 'rxjs';
import { Store } from '@ngxs/store';
import { Logout } from '@coolms/core-angular';
import { ShellApiService } from '../../api/shell-api.service';
import { TerminalService } from './terminal.service';
import { TerminalRefusedError } from './terminal.types';

/**
 * A refused execute request is a STATUS, decided before any stream, and it
 * says why: the problem detail is what the terminal prints and what the
 * elevation prompt shows. The service keeps it instead of flattening the
 * answer to `HTTP 403`.
 */
describe('TerminalService -- a refusal keeps its reason', () => {
    let service: TerminalService;
    let fetchSpy: Mock;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                TerminalService,
                { provide: Store, useValue: { selectSnapshot: () => ({ terminal: { executeUrl: '/api/v1/terminal/execute' } }) } },
                { provide: ShellApiService, useValue: {} },
            ],
        });
        service = TestBed.inject(TerminalService);
        fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValue(undefined as never);
    });

    function answer(status: number, body: string, type = 'application/problem+json'): Response {
        return new Response(body, { status, headers: { 'Content-Type': type } });
    }

    it('turns a declared refusal into a refusal carrying its detail', async () => {
        fetchSpy.mockResolvedValue(answer(403, JSON.stringify({
            type: '/errors/terminal/elevation-required', detail: '"sudo" needs an elevated session: elevate, then run it again.', status: 403,
        })));

        const failure = await new Promise<unknown>(resolve => {
            service.execute('sudo pwd', '/').subscribe({ next: () => expect.fail('no event was expected'), error: resolve });
        });

        expect(failure).toBeInstanceOf(TerminalRefusedError);
        const refused = failure as TerminalRefusedError;
        expect(refused.status).toBe(403);
        expect(refused.detail).toBe('"sudo" needs an elevated session: elevate, then run it again.');
        expect(refused.message).toBe(refused.detail);
    });

    it('says the generic sentence, never the status or an undeclared detail, for any other answer', async () => {
        for (const [status, body, type] of [
            [500, 'not json', 'text/plain'],
            [403, JSON.stringify({ detail: 'Access Denied.' }), 'application/problem+json'],
            [500, JSON.stringify({ type: '/errors/500', detail: 'PDOException at line 12' }), 'application/problem+json'],
        ] as const) {
            fetchSpy.mockResolvedValue(answer(status, body, type));

            const failure = await new Promise<unknown>(resolve => {
                service.execute('pwd', '/').subscribe({ next: () => expect.fail('no event was expected'), error: resolve });
            });

            expect(failure).toBeInstanceOf(TerminalRefusedError);
            expect((failure as TerminalRefusedError).detail).toBe('Something went wrong. Try again.');
        }
    });

    it('sends the line once per execute, with the stream accepted and the shell location aboard', async () => {
        fetchSpy.mockResolvedValue(answer(403, JSON.stringify({ detail: 'no' })));

        await new Promise<unknown>(resolve => {
            service.execute('sudo pwd', '/docs').subscribe({ error: resolve });
        });

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.lastCall! as [string, RequestInit];
        expect(url).toBe('/api/v1/terminal/execute');
        expect((init.headers as Record<string, string>)['Accept']).toBe('text/event-stream');
        expect(JSON.parse(init.body as string)).toEqual({ input: 'sudo pwd', cwd: '/docs' });
    });
});

/**
 * A path argument is completed against the WORKING DIRECTORY, which only the
 * client knows: the shell's place is client-held state, and a completion
 * request that did not carry it would ask the server about the root from
 * wherever the person stands.
 */
describe('TerminalService -- completion carries the shell location', () => {
    let service: TerminalService;
    let posted: { url: string; body: unknown } | null;
    let response: { suggestions: string[]; total?: number; sudo?: string[] };

    beforeEach(() => {
        posted = null;
        response = { suggestions: ['default/'] };
        TestBed.configureTestingModule({
            providers: [
                TerminalService,
                { provide: Store, useValue: { selectSnapshot: () => ({ terminal: { completeUrl: '/api/v1/terminal/complete' } }) } },
                { provide: ShellApiService, useValue: {} },
                {
                    provide: HttpClient,
                    useValue: {
                        post: (url: string, body: unknown) => {
                            posted = { url, body };
                            return of(response);
                        },
                    },
                },
            ],
        });
        service = TestBed.inject(TerminalService);
    });

    it('sends the working directory and the home directory with the line', async () => {
        const answer = await firstValueFrom(service.complete('cat def', 7, '/content', '/home/ada'));

        expect(posted).not.toBeNull();
        expect(posted!.url).toBe('/api/v1/terminal/complete');
        expect(posted!.body).toEqual({ input: 'cat def', cursorPos: 7, cwd: '/content', home: '/home/ada' });
        expect(answer.suggestions).toEqual(['default/']);
    });

    /**
     * The server caps a large answer and says how many there were. The count
     * has to survive the client, or a hundred of eighteen hundred reads as
     * the whole set.
     */
    it('keeps the total the server reported, so a capped answer can say so', async () => {
        response = { suggestions: ['a/', 'b/'], total: 1878 };

        const answer = await firstValueFrom(service.complete('ls /content/', 12));

        expect(answer.suggestions.length).toBe(2);
        expect(answer.total).toBe(1878);
    });

    /** An older server sends no total: then what arrived IS the total. */
    it('treats a missing total as "this is all of them"', async () => {
        response = { suggestions: ['a/', 'b/'] };

        const answer = await firstValueFrom(service.complete('ls /content/', 12));

        expect(answer.total).toBe(2);
    });

    /** The verbs that run only through sudo for this person (2026-10-13): marked as `help` marks them. */
    it('carries the sudo marks, and only for verbs it suggests', async () => {
        response = { suggestions: ['navi:delete', 'navi:seed', 'navi:tree'], sudo: ['navi:delete', 'navi:seed', 'rm'] };

        const answer = await firstValueFrom(service.complete('navi:', 5));

        expect(answer.sudo).toEqual(['navi:delete', 'navi:seed']);
    });

    it('marks nothing for a server that says nothing about sudo', async () => {
        response = { suggestions: ['navi:delete'] };

        const answer = await firstValueFrom(service.complete('navi:', 5));

        expect(answer.sudo).toEqual([]);
    });

    it('falls back to the root when the caller names no place', async () => {
        await firstValueFrom(service.complete('ls', 2));

        expect(posted!.body).toEqual({ input: 'ls', cursorPos: 2, cwd: '/', home: '/' });
    });
});

/**
 * A 401 on execute asks for one refresh. The session ends only when the refresh says it is over: a 401, or a refusal
 * of entry (`audience-not-granted`). A token for the other interface (403 `wrong-interface`) or any other refusal
 * keeps the person signed in, and the line fails.
 */
describe('TerminalService -- a refused refresh signs out only when the session is over', () => {
    const problem = (status: number, type: string): HttpErrorResponse =>
        new HttpErrorResponse({ status, error: { type, title: 'Refused', status } });

    async function runWith(refusal: HttpErrorResponse): Promise<unknown[]> {
        const dispatched: unknown[] = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                TerminalService,
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: () => ({ terminal: { executeUrl: '/api/v1/terminal/execute' } }),
                        dispatch: (action: unknown) => {
                            dispatched.push(action);
                            return of(undefined);
                        },
                    },
                },
                { provide: ShellApiService, useValue: { refresh: () => throwError(() => refusal) } },
            ],
        });
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }));
        await lastValueFrom(TestBed.inject(TerminalService).execute('ls')).catch(() => undefined);
        return dispatched;
    }

    it('keeps the session when the refresh answers 403 wrong-interface', async () => {
        const dispatched = await runWith(problem(403, '/errors/identity/wrong-interface'));
        expect(dispatched.some(a => a instanceof Logout)).toBe(false);
    });

    it('keeps the session on any other 403', async () => {
        const dispatched = await runWith(problem(403, '/errors/identity/something-else'));
        expect(dispatched.some(a => a instanceof Logout)).toBe(false);
    });

    it('signs out when the refresh answers 403 audience-not-granted', async () => {
        const dispatched = await runWith(problem(403, '/errors/identity/audience-not-granted'));
        expect(dispatched.some(a => a instanceof Logout)).toBe(true);
    });

    it('signs out when the refresh answers 401', async () => {
        const dispatched = await runWith(problem(401, '/errors/identity/invalid-refresh-token'));
        expect(dispatched.some(a => a instanceof Logout)).toBe(true);
    });
});
