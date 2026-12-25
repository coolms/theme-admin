import { HttpBackend } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { AppConfigState, SetAppConfig } from '@coolms/core-angular';
import { UserCalendarPreferencesService } from '@coolms/ui-angular';
import { kitConfigOf } from './editors-config';
import { PageHttpBackend } from './page-http-backend';
import { PAGE_SESSION, providePage } from './page-providers';

/**
 * The page runs on one session: HttpClient is sent through it (so a hosted editor's calls go as Workspace's person),
 * and the store the editors read their addresses from takes the manifest's `editors` part.
 */
describe('the editors page\'s providers', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: providePage((async () => new Response(null, { status: 404 })) as typeof fetch, 'https://example.test'),
        });
    });

    it('sends HttpClient through the page\'s session', () => {
        expect(TestBed.inject(HttpBackend)).toBeInstanceOf(PageHttpBackend);
        expect(TestBed.inject(PAGE_SESSION)).toBeDefined();
    });

    it('keeps the editors\' addresses in the store the kit reads', () => {
        const store = TestBed.inject(Store);
        expect(store.selectSnapshot(AppConfigState.manifest)).toBeNull();
        store.dispatch(new SetAppConfig(kitConfigOf({
            apiBase: '/api/v1',
            vfs: { fileContentUrl: '/api/v1/vfs/files/content?path={path}', binaryWriteUrl: '/api/v1/vfs/files/binary' },
        })));
        const manifest = store.selectSnapshot(AppConfigState.manifest);
        expect(manifest?.apiBase).toBe('/api/v1');
        expect(manifest?.vfs?.fileContentUrl).toBe('/api/v1/vfs/files/content?path={path}');
    });

    it('gives a hosted editor the date format and the clock of the person\'s own settings', () => {
        TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
        const settingsUrl = '/api/v1/auth/me/settings';
        TestBed.inject(Store).dispatch(new SetAppConfig(kitConfigOf({
            apiBase: '/api/v1',
            vfs: { fileContentUrl: '/api/v1/vfs/files/content?path={path}', binaryWriteUrl: '/api/v1/vfs/files/binary' },
            identity: { settingsUrl },
        })));
        const person = TestBed.inject(UserCalendarPreferencesService);
        expect(person.dateFormat()).toBe('yyyy-MM-dd');
        person.ensureLoaded().subscribe();
        const http = TestBed.inject(HttpTestingController);
        http.expectOne(settingsUrl).flush({ region: { dateFormat: 'dd/MM/yyyy', timeFormat: '12h' } });
        http.expectOne(settingsUrl + '/declared').flush([{ section: 'region', keys: [{ key: 'dateFormat', value: 'dd/MM/yyyy' }, { key: 'timeFormat', value: '12h' }] }]);
        expect([person.dateFormat(), person.timeFormat()]).toEqual(['dd/MM/yyyy', '12h']);
        http.verify();
    });

    it('leaves the dates as they are when the settings do not answer', () => {
        TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
        const settingsUrl = '/api/v1/auth/me/settings';
        TestBed.inject(Store).dispatch(new SetAppConfig(kitConfigOf({
            apiBase: '/api/v1',
            vfs: { fileContentUrl: '/api/v1/vfs/files/content?path={path}', binaryWriteUrl: '/api/v1/vfs/files/binary' },
            identity: { settingsUrl },
        })));
        const person = TestBed.inject(UserCalendarPreferencesService);
        const failed = vi.fn();
        person.ensureLoaded().subscribe({ error: failed });
        const http = TestBed.inject(HttpTestingController);
        for (const url of [settingsUrl, settingsUrl + '/declared']) http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
        expect([person.dateFormat(), person.timeFormat()]).toEqual(['yyyy-MM-dd', '24h']);
        expect(failed).not.toHaveBeenCalled();
    });
});
