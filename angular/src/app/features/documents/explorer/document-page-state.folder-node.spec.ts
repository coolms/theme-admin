import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { AppConfigState, NaviGraphService, UserPreferencesService } from '@coolms/core-angular';
import { capabilityContext } from '@coolms/ui-angular';

import { ConsoleSettingsService } from '../../settings/console-settings.service';
import { DocumentPageStateService } from './document-page-state.service';
import { VfsLiveEventsService } from '../../vfs/vfs-live-events.service';
import { EMPTY } from 'rxjs';

/**
 * The open folder's own node is what the folder's buttons (New folder, Upload) act on while nothing is selected: its
 * `capabilities` decide them. It is read when a folder opens, and an answer for a folder left since is never taken.
 */
describe('DocumentPageStateService: the open folder\'s node', () => {
    let http: HttpTestingController;
    let state: DocumentPageStateService;

    const kept: unknown[] = [];

    beforeEach(() => {
        kept.length = 0;
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                DocumentPageStateService,
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AppConfigState.manifest ? { apiBase: '/api/v1' } : null) } },
                { provide: UserPreferencesService, useValue: { getPageState: () => null, setPageState: (_page: string, one: unknown): void => { kept.push(one); } } },
                { provide: ConsoleSettingsService, useValue: { explorerView: () => null } },
                { provide: NaviGraphService, useValue: {} },
                { provide: VfsLiveEventsService, useValue: { watch: () => EMPTY } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        state = TestBed.inject(DocumentPageStateService);
    });

    it('asks for no folder and keeps none before the first one is known', () => {
        TestBed.tick();
        expect(http.match(() => true).map((r) => r.request.urlWithParams)).toEqual([]);
        expect(kept.filter((one) => 'lastPath' in (one as object))).toEqual([]);
        state.selectFolder('/home/u1/docs');
        TestBed.tick();
        expect(http.match(() => true).map((r) => r.request.urlWithParams)).toEqual(['/api/v1/vfs/files?path=%2Fhome%2Fu1%2Fdocs']);
        expect(kept).toContainEqual({ lastPath: '/home/u1/docs' });
    });

    it('is read when a folder opens, and its capabilities are the subject of the folder\'s buttons', () => {
        state.currentPath.set('/docs/shared/letters');
        TestBed.tick();
        const req = http.match((r) => r.url.startsWith('/api/v1/vfs/files')).pop()!;
        expect(req.request.urlWithParams).toBe('/api/v1/vfs/files?path=%2Fdocs%2Fshared%2Fletters');
        req.flush({ path: '/docs/shared/letters', capabilities: { 'vfs.folder.create': 'denied', 'vfs.folder.upload': 'allowed' } });
        const folder = state.currentFolderNode();
        expect(folder?.path).toBe('/docs/shared/letters');
        const ctx = capabilityContext([folder!]);
        expect(ctx['_capabilities']).toEqual({ 'vfs.folder.create': 'denied', 'vfs.folder.upload': 'allowed' });
    });

    it('never takes an answer for a folder left since, and holds nothing while the new one is read', () => {
        state.currentPath.set('/docs/a');
        TestBed.tick();
        const first = http.match((r) => r.urlWithParams === '/api/v1/vfs/files?path=%2Fdocs%2Fa').pop()!;
        state.currentPath.set('/docs/b');
        TestBed.tick();
        first.flush({ path: '/docs/a', capabilities: { 'vfs.folder.upload': 'allowed' } });
        expect(state.currentFolderNode(), 'the answer for /docs/a, which is no longer open').toBeNull();
        http.match((r) => r.urlWithParams === '/api/v1/vfs/files?path=%2Fdocs%2Fb').pop()!
            .flush({ path: '/docs/b', capabilities: { 'vfs.folder.upload': 'denied' } });
        expect(state.currentFolderNode()?.path).toBe('/docs/b');
    });
});
