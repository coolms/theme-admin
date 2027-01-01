import { HttpBackend, HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { AppConfigState, SetAppConfig } from '@coolms/core-angular';
import { EDITOR_PLACES, UserCalendarPreferencesService } from '@coolms/ui-angular';
import { kitConfigOf } from './editors-config';
import { PageHttpBackend } from './page-http-backend';
import { PAGE_SESSION, providePage } from './page-providers';
import { UnreadableFile } from './unreadable-file';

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

    it('asks for the place a file was left at, at the address of the api', async () => {
        TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
        const place = TestBed.inject(EDITOR_PLACES).before('the-id', 'wide');
        const asked = TestBed.inject(HttpTestingController).expectOne('/api/v1/document/place?id=the-id&width=wide');
        asked.flush({ sheet: 'Costs' });
        expect(await place).toEqual({ sheet: 'Costs' });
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

/** What the page hears of the read a hosted editor makes: whether the file can be read at all, and nothing that happens later. */
describe('the read of a file\'s content', () => {
    const DOCX = '/api/v1/document/docx/content?path=%2Fold.docx', SHARED = '/api/v1/document/xlsx/shared/01a2b8ef-7f74-7734-8f8c-329c6f45523d';
    let http: HttpTestingController, file: UnreadableFile;
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [...providePage((async () => new Response(null, { status: 404 })) as typeof fetch, 'https://example.test'), provideHttpClientTesting()],
        });
        http = TestBed.inject(HttpTestingController);
        file = TestBed.inject(UnreadableFile);
    });

    /** One read, answered so; what the editor that asked gets. */
    const answered = (url: string, status: number, body: object | null): unknown => {
        let got: unknown;
        TestBed.inject(HttpClient).get(url).subscribe({ next: (value) => (got = value), error: (err: { status: number }) => (got = err.status) });
        http.expectOne(url).flush(body, { status, statusText: 'x' });

        return got;
    };

    it('says a file the server cannot read, with its sentence or without one, and the editor hears it too', () => {
        expect(answered(DOCX, 422, { detail: 'This is not a Word file.' })).toBe(422);
        expect(file.said()).toEqual({ reason: 'This is not a Word file.' });
    });

    it('says it for a workbook somebody shared, and makes up no sentence', () => {
        answered(SHARED, 422, { title: 'Unprocessable Content' });
        expect(file.said()).toEqual({ reason: null });
    });

    it('says nothing for a missing right, a missing file or a fault of the server, and goes on listening', () => {
        for (const status of [403, 404, 429, 500, 503]) {
            answered(DOCX, status, { detail: 'Not now.' });
            expect(file.said(), String(status)).toBeNull();
        }
        answered(DOCX, 422, null);
        expect(file.said()).toEqual({ reason: null });
    });

    it('says nothing once the file was read, nor for another address', () => {
        answered('/api/v1/document/templates/01a2b8ef-7f74-7734-8f8c-329c6f45523d/data', 422, { detail: 'No template.' });
        expect(file.said()).toBeNull();
        expect(answered(DOCX, 200, { html: '' })).toEqual({ html: '' });
        answered(DOCX, 422, { detail: 'This is not a Word file.' });
        expect(file.said(), 'the person may have written in it by now').toBeNull();
    });
});
