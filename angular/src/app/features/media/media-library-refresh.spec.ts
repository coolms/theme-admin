import { computed, signal, type DestroyRef } from '@angular/core';
import { Subject } from 'rxjs';

import { MediaLibraryPage } from './media-library.page';
import type { MediaAssetDto } from './media.types';

interface ListAnswer {
    member: MediaAssetDto[];
    totalItems: number;
}

/** The parts of the page the list's loads read, built without the page's template or services. */
interface ListLoads {
    refreshInPlace(): void;
    resetAndLoad(): void;
    page: ReturnType<typeof signal<number>>;
}

const row = (i: number): MediaAssetDto => ({ id: 'a' + i, thumbnailUrl: null, originalUrl: null } as unknown as MediaAssetDto);

/** The quiet 15-minute refresh and a reset that comes while it runs. */
describe('MediaLibraryPage: a reset during a quiet refresh', () => {
    let calls: { page: number; limit: number; answer: Subject<ListAnswer> }[];
    let page: ListLoads;
    let assets: ReturnType<typeof signal<MediaAssetDto[]>>;

    beforeEach(() => {
        calls = [];
        assets = signal<MediaAssetDto[]>(Array.from({ length: 24 }, (_, i) => row(i)));
        const totalItems = signal(40);
        const state = {
            assets,
            totalItems,
            loading: signal(false),
            listError: signal(null),
            currentDir: signal('/media'),
            selectedIds: signal<string[]>([]),
            hasMore: computed(() => assets().length < totalItems()),
        };
        const fields = {
            state,
            svc: {
                list: (q: { page: number; limit: number }) => {
                    const answer = new Subject<ListAnswer>();
                    calls.push({ page: q.page, limit: q.limit, answer });
                    return answer;
                },
            },
            destroyRef: { onDestroy: () => () => undefined, destroyed: false } as unknown as DestroyRef,
            displayUrls: { markFetched: () => undefined },
            errors: { humanize: () => '' },
            search: signal(''),
            mimeFilter: signal(''),
            page: signal(1),
            limit: signal(24),
            loadId: 0,
            refreshing: false,
        };
        page = Object.assign(Object.create(MediaLibraryPage.prototype) as object, fields) as unknown as ListLoads;
    });

    it('asks for the reset\'s first page, and drops the refresh\'s late answer', () => {
        page.refreshInPlace();
        expect(calls.length).withContext('the refresh asked').toBe(1);

        page.resetAndLoad();
        expect(calls.length).withContext('the reset asked for its first page').toBe(2);
        expect(calls[1].page).toBe(1);

        calls[0].answer.next({ member: Array.from({ length: 24 }, (_, i) => row(100 + i)), totalItems: 40 });
        expect(assets().some((a) => a.id === 'a100')).withContext('the refresh\'s late answer is dropped').toBeFalse();

        calls[1].answer.next({ member: [row(7)], totalItems: 1 });
        expect(assets().map((a) => a.id)).toEqual(['a7']);
    });

    it('keeps only whole pages when a capped answer is short and more rows exist', () => {
        assets.set(Array.from({ length: 48 }, (_, i) => row(i)));
        page.refreshInPlace();
        expect(calls[0].limit).toBe(48);
        calls[0].answer.next({ member: Array.from({ length: 30 }, (_, i) => row(i)), totalItems: 60 });
        expect(assets().length).withContext('one whole page of 24 kept').toBe(24);
        expect(page.page()).toBe(1);
    });
});
