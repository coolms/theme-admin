import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Observable, of, Subject } from 'rxjs';

import { MediaPickerComponent } from './media-picker.component';
import { MediaService } from './media.service';
import type { MediaAssetDto, MediaListResponse } from './media.types';

/** A person's own files lie in a folder named by the account's id; the address they sign in with names none. */
describe('MediaPickerComponent, My files', () => {
    let user: { id: string; identifier: string } | null;
    let list: (asked: { dir?: string; status?: string }) => Observable<MediaListResponse>;

    const answer = (...member: Partial<MediaAssetDto>[]) => ({ member, totalItems: member.length, page: 1, limit: 50 }) as MediaListResponse;
    const picture = (id: string, more: Partial<MediaAssetDto> = {}): Partial<MediaAssetDto> => ({ id, mimeType: 'image/png', ...more });

    beforeEach(() => {
        list = () => of(answer());
        TestBed.configureTestingModule({
            imports:   [MediaPickerComponent],
            providers: [
                { provide: MediaService, useValue: { list: (asked: { dir?: string; status?: string }) => list(asked), listCollections: () => of([]), listPresets: () => of([]) } },
                { provide: Store,        useValue: { selectSnapshot: () => user } },
            ],
        });
        TestBed.overrideComponent(MediaPickerComponent, { set: { template: '', imports: [] } });
    });

    it('is the folder of the account', () => {
        user = { id: 'u-1', identifier: 'ann@example.test' };
        const picker = TestBed.createComponent(MediaPickerComponent).componentInstance;
        picker.setLibraryZone('private');

        expect([picker.zone(), picker.currentPath()]).toEqual(['private', '/home/u-1/media']);
        picker.setLibraryZone('shared');
        expect(picker.currentPath()).toBe('/media');
    });

    it('is the shared folder while nobody is known', () => {
        user = null;
        const picker = TestBed.createComponent(MediaPickerComponent).componentInstance;
        picker.setLibraryZone('private');

        expect(picker.currentPath()).toBe('/media');
    });

    it('lists the pictures that have no status, and none that failed or is not an image where images are asked for', () => {
        user = { id: 'u-1', identifier: 'ann@example.test' };
        const asked: (string | undefined)[] = [];
        list = (a) => {
            asked.push(a.status);
            return of(answer(
                picture('of no known type', { mimeType: null as unknown as string }),
                picture('own'), picture('broken', { status: 'failed' }), picture('sheet', { mimeType: 'text/csv' }),
            ));
        };
        const fixture = TestBed.createComponent(MediaPickerComponent);
        fixture.componentRef.setInput('options', { accept: 'image/*' });
        const picker = fixture.componentInstance;
        picker.setLibraryZone('private');
        picker.reload();
        expect(picker.assets().map((a) => a.id)).toEqual(['own']);

        picker.setLibraryZone('shared');
        picker.reload();
        expect(asked).toEqual([undefined, 'ready']);
    });

    it('stays on the screen when the answer for the shared folder comes after it', () => {
        user = { id: 'u-1', identifier: 'ann@example.test' };
        const shared = new Subject<MediaListResponse>();
        list = (a) => a.dir === '/media' ? shared : of(answer(picture('own')));
        const picker = TestBed.createComponent(MediaPickerComponent).componentInstance;
        picker.reload();
        picker.setLibraryZone('private');
        picker.reload();
        shared.next(answer(picture('of everybody')));

        expect([picker.assets().map((a) => a.id), picker.loading()]).toEqual([['own'], false]);
    });
});
