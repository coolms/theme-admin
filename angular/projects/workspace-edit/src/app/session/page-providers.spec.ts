import { HttpBackend } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { AppConfigState, SetAppConfig } from '@coolms/core-angular';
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
});
