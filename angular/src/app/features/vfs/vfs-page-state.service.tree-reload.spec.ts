import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { Subject } from 'rxjs';
import { ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import type { VfsNodeDto } from '@coolms/ui-angular';
import { VfsHomeLabelService } from './vfs-home-label.service';
import { VfsPageStateService } from './vfs-page-state.service';

/**
 * The tree starts its folders over after a change in the files (reload: a create, delete, rename, upload, paste, an
 * elevation change), never after a plain navigation or a next page: each of those used to list the whole tree again
 * from the root and show "Loading…" after the grid had loaded.
 */
describe('VfsPageStateService -- the tree starts over only after a change', () => {
    const LIST = '/api/v1/vfs/directories/list';
    let http: HttpTestingController;
    let elevation: Subject<unknown>;

    function setUp(): VfsPageStateService {
        TestBed.resetTestingModule();
        elevation = new Subject<unknown>();
        TestBed.configureTestingModule({
            providers: [
                VfsPageStateService,
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                { provide: VfsHomeLabelService, useValue: { register: () => undefined } },
                { provide: ElevationService, useValue: { changes$: elevation.asObservable() } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        return TestBed.inject(VfsPageStateService);
    }

    const node = (id: string): VfsNodeDto => ({ id, name: id, path: '/docs/' + id, type: 'file', capabilities: {} } as unknown as VfsNodeDto);
    const answerFolderReads = (): void => http.match(r => r.url.includes('/vfs/files?path='))
        .forEach(r => r.flush({ permissions: { read: true, write: true, execute: true } }));
    const firstPage = (cursor: string | null = null): void => {
        http.expectOne(r => r.url.startsWith(LIST) && !r.url.includes('cursor='))
            .flush({ member: [node('a')], hasMore: cursor !== null, nextCursor: cursor });
        answerFolderReads();
    };

    it('a navigation and a next page leave the tree as it is', () => {
        const state = setUp();
        state.navigateTo('/docs');
        firstPage('p2');
        state.loadMore();
        http.expectOne(r => r.url.includes('cursor=p2')).flush({ member: [node('b')], hasMore: false, nextCursor: null });
        state.navigateTo('/other');
        firstPage();

        expect(state.reloadTrigger()).toBe(0);
    });

    it('the control: a reload after a change tells the tree to start over, once', () => {
        const state = setUp();
        state.navigateTo('/docs');
        firstPage();
        state.reload();
        firstPage();
        expect(state.reloadTrigger()).toBe(1);

        state.navigateTo('/other');
        firstPage();
        expect(state.reloadTrigger()).withContext('the navigation after it does not').toBe(1);
    });

    it('an elevation change starts the tree over too: what may be seen changed', () => {
        const state = setUp();
        state.navigateTo('/docs');
        firstPage();
        elevation.next({});
        firstPage();
        expect(state.reloadTrigger()).toBe(1);
    });
});
