import { DOCUMENT, Location } from '@angular/common';
import { Injector, runInInjectionContext } from '@angular/core';
import type { NavigationError } from '@angular/router';
import { NativeDialogService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { partNotFetched } from '../shared/part-not-fetched';
import { pageNotOpened } from './page-not-opened';

const GONE = new TypeError('Failed to fetch dynamically imported module: https://example.test/admin/chunk-AB12.js');
const settled = () => new Promise(resolve => setTimeout(resolve, 0));

describe('a page whose part of the admin could not be fetched', () => {
    const dialogs = { confirm: vi.fn<(options: object) => Promise<boolean>>() };
    const toast = { error: vi.fn() };
    const unsaved = { mayLeave: vi.fn<(navigation?: number) => Promise<boolean>>() };
    let window: ReturnType<typeof browser>;

    function browser(href: string) {
        const at = new URL(href);
        const kept = new Map<string, string>();
        return {
            location: { href, pathname: at.pathname, search: at.search, assign: vi.fn(), reload: vi.fn() },
            history: { state: null, replaceState: vi.fn() },
            navigator: { onLine: true },
            sessionStorage: {
                getItem: (key: string) => kept.get(key) ?? null,
                setItem: (key: string, value: string) => void kept.set(key, value),
                removeItem: (key: string) => void kept.delete(key),
            },
        };
    }

    function fail(error: unknown, url = '/files/personal/plan.xlsx#edit', id = 7): Promise<unknown> {
        const injector = Injector.create({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: window } },
                { provide: Location, useValue: { prepareExternalUrl: (path: string) => '/admin' + path } },
                { provide: NativeDialogService, useValue: dialogs },
                { provide: ToastService, useValue: toast },
                { provide: UnsavedChangesService, useValue: unsaved },
            ],
        });
        runInInjectionContext(injector, () => pageNotOpened({ id, url, error } as NavigationError));
        return settled();
    }

    beforeEach(() => {
        vi.clearAllMocks();
        dialogs.confirm.mockResolvedValue(true);
        unsaved.mayLeave.mockResolvedValue(true);
        window = browser('https://example.test/admin/files/personal');
    });

    it('is told to the person, and the address asked for is loaded once they press Reload', async () => {
        await fail(GONE);
        expect(dialogs.confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'This page could not be opened',
            message: 'The admin may have been updated since you opened it.',
            confirmLabel: 'Reload',
        }));
        expect(window.location.assign).toHaveBeenCalledWith('/admin/files/personal/plan.xlsx#edit');
    });

    it('loads nothing by itself: Cancel stays on the page', async () => {
        dialogs.confirm.mockResolvedValue(false);
        await fail(GONE);
        expect(window.location.assign).not.toHaveBeenCalled();
        expect(window.location.reload).not.toHaveBeenCalled();
    });

    it('asks about unsaved changes, with the navigation they may have been answered for, and stays when told so', async () => {
        unsaved.mayLeave.mockResolvedValue(false);
        await fail(GONE);
        expect(unsaved.mayLeave).toHaveBeenCalledWith(7);
        expect(window.location.assign).not.toHaveBeenCalled();
    });

    it('loads the page again where the address differs only after its "#"', async () => {
        window = browser('https://example.test/admin/files/personal/plan.xlsx#view');
        await fail(GONE);
        expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/admin/files/personal/plan.xlsx#edit');
        expect(window.location.reload).toHaveBeenCalledTimes(1);
        expect(window.location.assign).not.toHaveBeenCalled();
    });

    it('says once that a reload did not help, and offers the start page instead of another', async () => {
        await fail(GONE);
        window.location.assign.mockClear();
        dialogs.confirm.mockClear();

        await fail(GONE, '/files/personal/plan.xlsx#edit', 1);
        expect(dialogs.confirm).toHaveBeenCalledTimes(1);
        expect(dialogs.confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'Reloading did not help. Try again later.', confirmLabel: 'Go to the start page', cancelLabel: '' }));
        expect(window.location.assign).toHaveBeenCalledWith('/admin/');

        await fail(GONE, '/files/personal/plan.xlsx#edit', 1);
        expect(dialogs.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ confirmLabel: 'Reload' }));
    });

    it('leads to the start page however that message is closed: there is no page under it', async () => {
        await fail(GONE);
        window.location.assign.mockClear();
        dialogs.confirm.mockResolvedValue(false);
        await fail(GONE, '/files/personal/plan.xlsx#edit', 1);
        expect(window.location.assign).toHaveBeenCalledWith('/admin/');
    });

    it('offers the reload again where the page was opened in between: that is another failure', async () => {
        await fail(GONE);
        await fail(GONE, '/files/personal/plan.xlsx#edit', 9);
        expect(dialogs.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ confirmLabel: 'Reload' }));
    });

    it('says nothing of an update with no connection', async () => {
        window.navigator.onLine = false;
        await fail(GONE);
        expect(toast.error).toHaveBeenCalledWith('There is no connection. Try again when you are connected.', 'This page could not be opened');
        expect(dialogs.confirm).not.toHaveBeenCalled();
    });

    it('is no other failure: a refusal or a fault of the page is left as it is', async () => {
        for (const other of [new TypeError('x is not a function'), new Error('403'), { status: 403 }, null]) await fail(other);
        expect(dialogs.confirm).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('is known by the words of each browser', () => {
        expect(partNotFetched(GONE)).toBe(true);
        expect(partNotFetched(new TypeError('error loading dynamically imported module: https://example.test/a.js'))).toBe(true);
        expect(partNotFetched(new TypeError('Importing a module script failed.'))).toBe(true);
        expect(partNotFetched(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
        expect(partNotFetched(new Error(GONE.message))).toBe(false);
    });
});
