import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';

import { MediaPickerComponent } from './media-picker.component';
import { MediaService } from './media.service';

/** A person's own files lie in a folder named by the account's id; the address they sign in with names none. */
describe('MediaPickerComponent, My files', () => {
    let user: { id: string; identifier: string } | null;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports:   [MediaPickerComponent],
            providers: [
                { provide: MediaService, useValue: { list: () => of({ member: [], totalItems: 0, page: 1, limit: 50 }), listCollections: () => of([]), listPresets: () => of([]) } },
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
});
