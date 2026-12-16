import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { AppConfigState, NaviGraphService, UserPreferencesService } from '@coolms/core-angular';
import type { VfsNodeDto } from '@coolms/ui-angular';

import { ConsoleSettingsService } from '../../settings/console-settings.service';
import { VfsLiveEventsService, type VfsNodeChangeEvent } from '../../vfs/vfs-live-events.service';
import { DocumentPageStateService, LIVE_SETTLE_MS } from './document-page-state.service';

/**
 * A file made, uploaded, copied or deleted shows at once: each of the page's three lists (the templates, the folder's
 * documents, its subfolders) is asked to read again. This person's own change asks at once; someone else's arrives on
 * the open folder's channel and asks once the burst settles.
 */
describe('DocumentPageStateService: a change in the open folder shows without a reload', () => {
    let state: DocumentPageStateService;
    let channels: Map<string, Subject<VfsNodeChangeEvent>>;
    let reads: { templates: number; documents: number };

    const folder = (id: string): VfsNodeDto => ({ id, path: '/docs/' + id }) as unknown as VfsNodeDto;
    const event = (folderId: string, nodeId: string): VfsNodeChangeEvent =>
        ({ type: 'node.created', parentNodeId: folderId, nodeId, previousParentNodeId: null });

    beforeEach(() => {
        vi.useFakeTimers();
        channels = new Map();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                DocumentPageStateService,
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AppConfigState.manifest ? { apiBase: '/api/v1' } : null) } },
                { provide: UserPreferencesService, useValue: { getPageState: () => null, setPageState: (): void => undefined } },
                { provide: ConsoleSettingsService, useValue: { explorerView: () => null } },
                { provide: NaviGraphService, useValue: {} },
                {
                    provide: VfsLiveEventsService,
                    useValue: {
                        watch: (id: string) => {
                            const channel = new Subject<VfsNodeChangeEvent>();
                            channels.set(id, channel);
                            return channel;
                        },
                    },
                },
            ],
        });
        state = TestBed.inject(DocumentPageStateService);
        // The folder-node effect's first run (no folder open) happens before any test opens one.
        TestBed.tick();
        reads = { templates: 0, documents: 0 };
        state.refreshRequested$.subscribe(() => reads.templates++);
        state.refreshInstancesRequested$.subscribe(() => reads.documents++);
    });

    afterEach(() => vi.useRealTimers());

    it('an own change asks the templates, the folder\'s documents and its subfolders to read again', () => {
        const folders = state.folderVersion();

        state.showOwnChange();

        expect(reads).toEqual({ templates: 1, documents: 1 });
        expect(state.folderVersion()).toBe(folders + 1);
    });

    it('someone else\'s burst of changes in the open folder reads the lists again once, when it settles', () => {
        state.currentFolderNode.set(folder('f1'));
        TestBed.tick();
        const folders = state.folderVersion();

        channels.get('f1')!.next(event('f1', 'a'));
        channels.get('f1')!.next(event('f1', 'b'));
        vi.advanceTimersByTime(LIVE_SETTLE_MS - 1);
        expect(reads.documents).toBe(0);
        vi.advanceTimersByTime(1);

        expect(reads).toEqual({ templates: 1, documents: 1 });
        expect(state.folderVersion()).toBe(folders + 1);
    });

    it('the list has one selection, a template or a document, and the view on screen decides which one is acted on', () => {
        const file = { id: 'd1', name: 'Plan.xlsx', path: '/docs/Plan.xlsx', extension: 'xlsx', mimeType: null } as unknown as Parameters<typeof state.selectDocument>[0];
        state.selectTemplate('t1');
        state.selectDocument(file);
        expect(state.selectedId()).toBeNull();
        expect(state.focusedInstance()).toMatchObject({ id: 'd1', generatedFileId: 'd1', vfsPath: '/docs/Plan.xlsx', outputFormat: 'xlsx', status: 'uploaded' });

        state.selectTemplate('t1');
        expect(state.focusedInstance()).toBeNull();
    });

    it('an event about the open folder itself is not a change to what it holds', () => {
        state.currentFolderNode.set(folder('f1'));
        TestBed.tick();

        channels.get('f1')!.next(event('parent', 'f1'));
        vi.advanceTimersByTime(LIVE_SETTLE_MS);

        expect(reads.documents).toBe(0);
    });

    it('a folder left is no longer listened to', () => {
        state.currentFolderNode.set(folder('f1'));
        TestBed.tick();
        const left = channels.get('f1')!;
        state.currentFolderNode.set(folder('f2'));
        TestBed.tick();

        expect(left.observed).toBe(false);
        left.next(event('f1', 'a'));
        vi.advanceTimersByTime(LIVE_SETTLE_MS);
        expect(reads.documents).toBe(0);

        channels.get('f2')!.next(event('f2', 'b'));
        vi.advanceTimersByTime(LIVE_SETTLE_MS);
        expect(reads.documents).toBe(1);
    });
});
