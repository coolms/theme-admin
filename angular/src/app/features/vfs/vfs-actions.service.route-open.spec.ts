import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of, throwError } from 'rxjs';
import { ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { FileEditorRegistry, NativeDialogService, VfsNodeDto } from '@coolms/ui-angular';
import { OPENS_TO_EVERYONE, openingOf, openingQuestion, VfsActionsService } from './vfs-actions.service';
import { VfsClipboardService } from './vfs-clipboard.service';
import { VfsPageStateService } from './vfs-page-state.service';
import type { ChmodPayload } from './dialogs/vfs-chmod-dialog.component';

/**
 * A route node's mode opened to everyone asks once: the server refuses the change once (409, how
 * many routes it opens and up to five of them by name), the person is asked, and a yes sends it again, confirmed.
 */
describe('VfsActionsService: a route opened to everyone asks once', () => {
    const PAYLOAD = { mode: '0755', recursive: true } as unknown as ChmodPayload;
    const node = { path: '/api/v1/tree', name: 'tree', mode: '0750', type: 'directory' } as unknown as VfsNodeDto;
    const opening = (routes: number, sample: string[]) => new HttpErrorResponse({
        status: 409,
        error: { type: OPENS_TO_EVERYONE, detail: 'It opens routes.', path: '/api/v1/tree', routes, opensToEveryone: 1, sample },
    });

    const opened = vi.fn((_window: unknown, _config: unknown) => ({ closed: of(PAYLOAD) }));

    function service(answers: Array<() => unknown>, yes = true): { svc: VfsActionsService; patch: Mock; confirm: Mock } {
        const patch = vi.fn(() => answers.shift()!() as never);
        const confirm = vi.fn(() => Promise.resolve(yes));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                VfsActionsService,
                { provide: HttpClient, useValue: { patch } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: VfsPageStateService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'The server said why.' } },
                { provide: NativeDialogService, useValue: { confirm } },
                { provide: Dialog, useValue: { open: opened } },
                { provide: FileEditorRegistry, useValue: {} },
                { provide: VfsClipboardService, useValue: {} },
                { provide: ElevationService, useValue: {} },
            ],
        });
        const svc = TestBed.inject(VfsActionsService);
        vi.spyOn(svc as unknown as { reload: () => void }, 'reload').mockImplementation(() => undefined);
        vi.spyOn(svc as unknown as { isAuthenticated: () => boolean }, 'isAuthenticated').mockReturnValue(true);
        return { svc, patch, confirm };
    }

    it('names the node, the count of routes it reaches and up to five of them, the rest as a count', () => {
        const q = openingQuestion({ path: '/api/v1/tree', routes: 7, sample: ['/api/v1/a', '/api/v1/b', '/api/v1/c', '/api/v1/d', '/api/v1/e'] });
        expect(q.title).toBe('Open to everyone?');
        expect(q.message).toBe('/api/v1/tree opens to every signed-in person who is not its owner or in its group. '
            + 'It reaches 7 routes: /api/v1/a, /api/v1/b, /api/v1/c, /api/v1/d, /api/v1/e, and 2 more.');
        expect(openingQuestion({ path: '/api/v1/x', routes: 1, sample: ['/api/v1/x'] }).message).toContain('It reaches 1 route: /api/v1/x.');
        expect(openingOf(new HttpErrorResponse({ status: 409, error: { type: '/errors/vfs/other' } }))).toBeNull();
    });

    it('the opening refused once is asked once; a yes sends the same change again, confirmed', async () => {
        const { svc, patch, confirm } = service([
            () => throwError(() => opening(2, ['/api/v1/a', '/api/v1/b'])),
            () => of({}),
        ]);
        await svc.chmod(node);

        expect(confirm).toHaveBeenCalledOnce();
        expect(confirm.mock.lastCall![0].message).toContain('It reaches 2 routes: /api/v1/a, /api/v1/b.');
        expect(patch).toHaveBeenCalledTimes(2);
        expect(patch.mock.calls[0][1]).not.toHaveProperty('confirmed');
        expect(patch.mock.calls[1][1]).toMatchObject({ mode: '0755', path: '/api/v1/tree', confirmed: true, confirmedRoutes: 2 });
    });

    it('the window is given the words of the group of the row that was clicked', async () => {
        const { svc } = service([() => of({})]);
        await svc.chmod({ ...node, groupDescription: 'Everyone who is signed in, including customers.' });

        expect(opened.mock.lastCall![1]).toMatchObject({ data: { groupDescription: 'Everyone who is signed in, including customers.' } });
    });

    it('a no sends nothing more', async () => {
        const { svc, patch, confirm } = service([() => throwError(() => opening(1, ['/api/v1/a']))], false);
        await svc.chmod(node);

        expect(confirm).toHaveBeenCalledOnce();
        expect(patch).toHaveBeenCalledOnce();
    });

    it('a confirmed change refused again for the same count says the refusal; it never asks the same question twice', async () => {
        const { svc, patch, confirm } = service([
            () => throwError(() => opening(1, ['/api/v1/a'])),
            () => throwError(() => opening(1, ['/api/v1/a'])),
        ]);
        await svc.chmod(node);

        expect(patch).toHaveBeenCalledTimes(2);
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(confirm.mock.calls[1][0]).toMatchObject({ title: 'Error', message: 'The server said why.' });
    });

    it('a count that moved while asked is a new question, with the new number', async () => {
        const { svc, patch, confirm } = service([
            () => throwError(() => opening(2, ['/api/v1/a', '/api/v1/b'])),
            () => throwError(() => opening(3, ['/api/v1/a', '/api/v1/b', '/api/v1/c'])),
            () => of({}),
        ]);
        await svc.chmod(node);

        expect(confirm).toHaveBeenCalledTimes(2);
        expect(confirm.mock.calls[1][0].message).toContain('It reaches 3 routes');
        expect(patch).toHaveBeenCalledTimes(3);
        expect(patch.mock.calls[2][1]).toMatchObject({ confirmed: true, confirmedRoutes: 3 });
    });

    it('the control: a change that opens none is sent once and asks nothing', async () => {
        const { svc, patch, confirm } = service([() => of({})]);
        await svc.chmod(node);

        expect(patch).toHaveBeenCalledOnce();
        expect(confirm).not.toHaveBeenCalled();
    });
});
