import { signal } from '@angular/core';
import { of, Subject } from 'rxjs';
import type { Observable } from 'rxjs';
import { vi } from 'vitest';

import type { VfsNodeChangeEvent } from '../vfs/vfs-live-events.service';
import { MediaLibraryPage } from './media-library.page';

interface Change {
    dir: string;
    gone: boolean;
}

/** The parts of the page that follow its open collection, built without the page's template or services. */
interface Follows {
    changesIn(dir: string): Observable<Change>;
    followChange(change: Change): void;
}

describe('MediaLibraryPage: what happens to the open collection', () => {
    const OPEN = '/media/trips';
    let page: Follows;
    let currentDir: ReturnType<typeof signal<string>>;
    let events: Subject<VfsNodeChangeEvent>;
    let watched: string[];
    let done: string[];

    const event = (type: VfsNodeChangeEvent['type'], nodeId: string): VfsNodeChangeEvent =>
        ({ type, nodeId, parentNodeId: 'above', previousParentNodeId: null });

    beforeEach(() => {
        vi.useFakeTimers();
        currentDir = signal(OPEN);
        events = new Subject();
        watched = [];
        done = [];
        const fields = {
            state: { currentDir },
            liveEvents: { watch: (id: string) => { watched.push(id); return events; } },
            toast: { info: (title: string, name: string) => done.push(`${title}: ${name}`) },
            statFolderId: (dir: string) => of(dir === OPEN ? 'trips-id' : null),
            resetAndLoad: () => done.push('read again'),
            loadCollections: () => done.push('tree read again'),
        };
        page = Object.assign(Object.create(MediaLibraryPage.prototype) as object, fields) as unknown as Follows;
    });

    afterEach(() => vi.useRealTimers());

    it('tells the end of the collection itself from the end of what lies in it', () => {
        const seen: boolean[] = [];
        page.changesIn(OPEN).subscribe(change => seen.push(change.gone));

        for (const [type, nodeId] of [['node.deleted', 'photo-id'], ['node.renamed', 'trips-id'], ['node.deleted', 'trips-id']] as const) {
            events.next(event(type, nodeId));
            vi.advanceTimersByTime(300);
        }

        expect(watched).toEqual(['trips-id']);
        expect(seen).toEqual([false, false, true]);
    });

    it('takes several changes in a row for one', () => {
        const seen: boolean[] = [];
        page.changesIn(OPEN).subscribe(change => seen.push(change.gone));

        for (const photo of ['a', 'b', 'c']) events.next(event('node.created', photo));
        expect(seen).toEqual([]);
        vi.advanceTimersByTime(300);

        expect(seen).toEqual([false]);
    });

    it('says the end of the collection at once, and nothing that follows hides it', () => {
        const seen: boolean[] = [];
        page.changesIn(OPEN).subscribe(change => seen.push(change.gone));

        events.next(event('node.deleted', 'photo-id'));
        events.next(event('node.deleted', 'trips-id'));
        expect(seen).toEqual([true]);
        events.next(event('node.deleted', 'photo-id'));

        expect(seen).toEqual([true]);
    });

    it('says the end once, and what follows it only as a change, after the wait', () => {
        page.changesIn(OPEN).subscribe(change => page.followChange(change));

        events.next(event('node.deleted', 'trips-id'));
        events.next(event('node.deleted', 'photo-id'));
        const said = ['This collection was deleted: trips', 'tree read again'];
        expect(done).toEqual(said);
        vi.advanceTimersByTime(300);

        expect(done).toEqual([...said, 'read again']);
        expect(currentDir()).toBe('/media');
    });

    it('watches nothing where the collection cannot be read', () => {
        page.changesIn('/media/closed').subscribe();
        expect(watched).toEqual([]);
    });

    it('reads the list again when something in it changed', () => {
        page.followChange({ dir: OPEN, gone: false });
        expect(done).toEqual(['read again']);
        expect(currentDir()).toBe(OPEN);
    });

    it('leaves a deleted collection for its space, and says so', () => {
        page.followChange({ dir: OPEN, gone: true });
        expect(done).toEqual(['This collection was deleted: trips', 'tree read again']);
        expect(currentDir()).toBe('/media');

        currentDir.set('/home/u1/media/trips/may');
        page.followChange({ dir: '/home/u1/media/trips/may', gone: true });
        expect(currentDir()).toBe('/home/u1/media');
    });

    it('says nothing when the person has left it already', () => {
        currentDir.set('/media/other');
        page.followChange({ dir: OPEN, gone: true });
        expect(done).toEqual([]);
        expect(currentDir()).toBe('/media/other');
    });
});
