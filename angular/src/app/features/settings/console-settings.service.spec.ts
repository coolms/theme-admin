import { vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SidebarStateService } from '@coolms/core-angular';
import { UserCalendarPreferencesService } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';

import { ConsoleSettingsService } from './console-settings.service';

const READ = '/api/v1/auth/me/settings/declared?host=console';
const SAVE = '/api/v1/auth/me/settings/console';

function key(name: string, value: unknown, own: unknown = null, locked = false): Record<string, unknown> {
    return { key: name, value, own, locked };
}

describe('ConsoleSettingsService', () => {
    let http: HttpTestingController;
    let service: ConsoleSettingsService;
    let collapsed: ReturnType<typeof signal<boolean>>;
    let zones: unknown[];

    function answer(keys: ReadonlyArray<Record<string, unknown>>, version: string | null = 'v1'): void {
        service.load().subscribe();
        http.expectOne(READ).flush([{ section: 'console', version, keys }]);
        TestBed.flushEffects();
    }

    beforeEach(() => {
        zones = [];
        collapsed = signal(false);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                {
                    provide: UserCalendarPreferencesService,
                    useValue: { followDeviceZone: (z: string | null) => zones.push(z) },
                },
                {
                    provide: SidebarStateService,
                    useValue: { collapsed, toggle: () => collapsed.update(v => !v) },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(ConsoleSettingsService);
    });

    afterEach(() => {
        // An answer with no time zone setting follows the device, so a load also reports its zone: answered here
        // unless the test looked at it.
        http.match('/api/v1/auth/me/device-timezone').filter(r => !r.cancelled)
            .forEach(r => r.flush(null, { status: 204, statusText: 'No Content' }));
        http.verify();
    });

    it('leaves the pages as they were when nothing could be read, and writes nothing', () => {
        service.load().subscribe();
        http.expectOne(READ).flush('no', { status: 500, statusText: 'Server Error' });
        collapsed.set(true);
        TestBed.flushEffects();

        expect(service.pageSize()).toBe(50);
        expect(service.explorerView()).toBeNull();
        expect(service.vfsView()).toBeNull();
    });

    it('a read that does not answer lets the console open, with nothing chosen', async () => {
        vi.useFakeTimers();
        let done = false;
        service.load().subscribe(() => { done = true; });
        const read = http.expectOne(READ);

        await vi.advanceTimersByTimeAsync(4999);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(1);

        expect(done).toBe(true);
        expect(read.cancelled).toBe(true);
        expect(service.pageSize()).toBe(50);
    });

    it('a save that does not answer may have gone through: the next one names the version the server has now', async () => {
        vi.useFakeTimers();
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        const first = http.expectOne(SAVE);
        await vi.advanceTimersByTimeAsync(5000);
        expect(first.cancelled).toBe(true);
        http.expectOne(READ).flush([
            { section: 'console', version: 'v2', keys: [key('sidebarCollapsed', true, true)] },
        ]);
        TestBed.flushEffects();
        expect(collapsed()).toBe(true);
        http.expectNone(SAVE);

        collapsed.set(false);
        TestBed.flushEffects();
        const next = http.expectOne(SAVE);
        expect(next.request.headers.get('If-Match')).toBe('"v2"');
        next.flush({}, { headers: { ETag: '"v3"' } });
        TestBed.flushEffects();
    });

    it('a save that does not answer and was not applied: the value the server holds stands', async () => {
        vi.useFakeTimers();
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        http.expectOne(SAVE);
        await vi.advanceTimersByTimeAsync(5000);
        http.expectOne(READ).flush([
            { section: 'console', version: 'v1', keys: [key('sidebarCollapsed', false, false)] },
        ]);
        TestBed.flushEffects();

        expect(collapsed()).toBe(false);
        http.expectNone(SAVE);
    });

    it('a read that fails keeps nothing of the last read: it may have been another person', () => {
        answer([key('pageSize', 25, 25), key('viewMode', 'tiles', 'tiles'), key('sidebarCollapsed', false, false)]);

        service.load().subscribe();
        http.expectOne(READ).flush('no', { status: 500, statusText: 'Server Error' });
        collapsed.set(true);
        TestBed.flushEffects();

        expect(service.pageSize()).toBe(50);
        expect(service.explorerView()).toBeNull();
    });

    function region(timezone: string, own: string | null = timezone, locked = false): void {
        service.load().subscribe();
        http.expectOne(READ).flush([
            { section: 'region', version: 'r', keys: [key('timezone', timezone, own, locked)] },
        ]);
        TestBed.flushEffects();
    }

    function told(zone: string): void {
        const put = http.expectOne('/api/v1/auth/me/device-timezone');
        expect(put.request.method).toBe('PUT');
        expect(put.request.body).toEqual({ timezone: zone });
        put.flush(null, { status: 204, statusText: 'No Content' });
    }

    function deviceMovesTo(zone: string): void {
        vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
            resolvedOptions: () => ({ timeZone: zone }),
        } as unknown as Intl.DateTimeFormat);
        document.dispatchEvent(new Event('visibilitychange'));
    }

    it('a person on automatic: the server is told this device\'s zone, and the dates here use it', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

        region('automatic');

        const told = http.expectOne('/api/v1/auth/me/device-timezone');
        expect(told.request.method).toBe('PUT');
        expect(told.request.body).toEqual({ timezone: here });
        told.flush(null, { status: 204, statusText: 'No Content' });
        expect(zones).toEqual([here]);
    });

    it('a person who chose a zone: the device is not reported, and nothing overrides their zone', () => {
        region('Europe/Berlin');

        http.expectNone('/api/v1/auth/me/device-timezone');
        expect(zones).toEqual([null]);
    });

    it('no time zone setting at all: the device\'s, reported', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
        service.load().subscribe();
        http.expectOne(READ).flush([{ section: 'region', version: 'r', keys: [] }]);
        TestBed.flushEffects();

        told(here);
        expect(zones).toEqual([here]);
    });

    it('a report that failed is sent again when the page is shown', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
        region('automatic');
        http.expectOne('/api/v1/auth/me/device-timezone').flush('no', { status: 503, statusText: 'Unavailable' });

        document.dispatchEvent(new Event('visibilitychange'));

        told(here);
        document.dispatchEvent(new Event('visibilitychange'));
        http.expectNone('/api/v1/auth/me/device-timezone');
    });

    it('a person with no choice follows the device, not the installation\'s zone', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

        region('Europe/Berlin', null);

        told(here);
        expect(zones).toEqual([here]);
    });

    it('a zone the installation locks wins over automatic: nothing is reported or followed', () => {
        region('Europe/Moscow', 'automatic', true);

        http.expectNone('/api/v1/auth/me/device-timezone');
        expect(zones).toEqual([null]);
    });

    it('an installation locked to automatic follows the device', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

        region('automatic', 'Europe/Berlin', true);

        told(here);
        expect(zones).toEqual([here]);
    });

    it('the device moved to another zone: reported again when the page is shown', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
        region('automatic');
        told(here);
        const other = 'Asia/Tokyo' === here ? 'America/Lima' : 'Asia/Tokyo';

        deviceMovesTo(other);

        told(other);
        expect(zones).toEqual([here, other]);
    });

    it('the same zone when shown again: nothing more is reported', () => {
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
        region('automatic');
        told(here);

        document.dispatchEvent(new Event('visibilitychange'));

        http.expectNone('/api/v1/auth/me/device-timezone');
        expect(zones).toEqual([here]);
    });

    it('a person who chose a zone: a device that moves is not reported', () => {
        region('Europe/Berlin');

        deviceMovesTo('Asia/Tokyo');

        http.expectNone('/api/v1/auth/me/device-timezone');
        expect(zones).toEqual([null]);
    });

    it('answers the value in force', () => {
        answer([key('pageSize', 100), key('viewMode', 'tiles')]);

        expect(service.pageSize()).toBe(100);
        expect(service.explorerView()).toBe('large');
        expect(service.vfsView()).toBe('grid');
    });

    it('maps list to each vocabulary, and page to none', () => {
        answer([key('viewMode', 'list')]);
        expect(service.explorerView()).toBe('details');
        expect(service.vfsView()).toBe('list');

        answer([key('viewMode', 'page')]);
        expect(service.explorerView()).toBeNull();
        expect(service.vfsView()).toBeNull();
    });

    it('a value the server holds wins over the device, with no write', () => {
        collapsed.set(true);

        answer([key('sidebarCollapsed', false, false)]);

        expect(collapsed()).toBe(false);
    });

    it('with none held, the device state that differs is saved once, naming the version', () => {
        collapsed.set(true);

        answer([key('sidebarCollapsed', false)]);

        expect(collapsed()).toBe(true);
        const save = http.expectOne(SAVE);
        expect(save.request.method).toBe('PATCH');
        expect(save.request.headers.get('If-Match')).toBe('"v1"');
        expect(save.request.body).toEqual({ sidebarCollapsed: true });
        save.flush({}, { headers: { ETag: '"v2"' } });
        TestBed.flushEffects();
    });

    it('with none held and the device at the default, writes nothing', () => {
        answer([key('sidebarCollapsed', false)]);

        expect(collapsed()).toBe(false);
    });

    it('a toggle is saved over the version the last save answered', () => {
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        http.expectOne(SAVE).flush({}, { headers: { ETag: '"v2"' } });
        TestBed.flushEffects();

        collapsed.set(false);
        TestBed.flushEffects();
        const second = http.expectOne(SAVE);
        expect(second.request.headers.get('If-Match')).toBe('"v2"');
        second.flush({}, { headers: { ETag: '"v3"' } });
        TestBed.flushEffects();
    });

    it('a toggle made during a save is saved after it, not over a stale version', () => {
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        const first = http.expectOne(SAVE);
        collapsed.set(false);
        TestBed.flushEffects();
        collapsed.set(true);
        TestBed.flushEffects();
        http.expectNone(SAVE);
        collapsed.set(false);
        TestBed.flushEffects();

        first.flush({}, { headers: { ETag: '"v2"' } });
        TestBed.flushEffects();
        const second = http.expectOne(SAVE);
        expect(second.request.headers.get('If-Match')).toBe('"v2"');
        expect(second.request.body).toEqual({ sidebarCollapsed: false });
        second.flush({}, { headers: { ETag: '"v3"' } });
        TestBed.flushEffects();
    });

    it('a locked key is applied and never written', () => {
        collapsed.set(true);

        answer([key('sidebarCollapsed', false, true, true)]);
        expect(collapsed()).toBe(false);

        collapsed.set(true);
        TestBed.flushEffects();
    });

    it('saved on another device since: that value stands', () => {
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        http.expectOne(SAVE).flush('', { status: 412, statusText: 'Precondition Failed' });
        http.expectOne(READ).flush([
            { section: 'console', version: 'v9', keys: [key('sidebarCollapsed', false, false)] },
        ]);
        TestBed.flushEffects();

        expect(collapsed()).toBe(false);
    });

    it('a save that fails is not tried again until the next change', () => {
        answer([key('sidebarCollapsed', false, false)]);

        collapsed.set(true);
        TestBed.flushEffects();
        http.expectOne(SAVE).flush('', { status: 500, statusText: 'Server Error' });
        TestBed.flushEffects();

        expect(collapsed()).toBe(true);
    });

    it('a section that is not declared makes no write', () => {
        collapsed.set(true);

        service.load().subscribe();
        http.expectOne(READ).flush([{ section: 'region', version: 'v1', keys: [] }]);
        TestBed.flushEffects();

        expect(service.pageSize()).toBe(50);
    });
});
