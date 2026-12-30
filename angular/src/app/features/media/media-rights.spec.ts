import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, defer, of, throwError } from 'rxjs';

import { VfsApiService } from '../vfs/vfs-api.service';
import { CollectionPermissionsComponent } from './collection-permissions.component';
import { MediaPermissionsComponent } from './media-permissions.component';
import {
    COLLECTION_PRESETS, collectionMode, collectionPreset, IMAGE_PRESETS, imageMode, imagePreset, rightsOf, thumbnailsMode,
    withGroup, withOthers,
} from './media-rights';
import { MediaService } from './media.service';

describe('The rights of an image and of a collection', () => {
    it('are read from the mode, and written back as the same mode', () => {
        for (const mode of [0o600, 0o640, 0o660, 0o644, 0o664]) expect(imageMode(rightsOf(mode))).toBe(mode);
        for (const mode of [0o2700, 0o2750, 0o2770, 0o2755, 0o2775]) expect(collectionMode(rightsOf(mode))).toBe(mode);
    });

    it('have the name that the server gives them', () => {
        const collection = (mode: number) => collectionPreset(rightsOf(mode));

        expect([0o2775, 0o2750, 0o2770, 0o2700].map(collection)).toEqual(['public', 'members', 'private', 'secret']);
        expect(collection(0o2755), 'the public one lets the group change it').toBe('');
        for (const preset of COLLECTION_PRESETS) expect(collectionPreset(preset)).toBe(preset.key);
        for (const preset of IMAGE_PRESETS) expect(imagePreset(preset)).toBe(preset.key);
        expect(imagePreset({ group: 'rw', others: '' })).toBe('');
    });

    it('let nobody but the media library write thumbnails, and show them to all for a public or members collection', () => {
        expect(COLLECTION_PRESETS.map(thumbnailsMode)).toEqual([0o2755, 0o2755, 0o2750, 0o2750]);
    });

    it('never give everyone what the group is refused', () => {
        expect(withOthers({ group: '', others: '' }, 'r')).toEqual({ group: 'r', others: 'r' });
        expect(withOthers({ group: 'rw', others: '' }, 'r')).toEqual({ group: 'rw', others: 'r' });
        expect(withGroup({ group: 'rw', others: 'r' }, '')).toEqual({ group: '', others: '' });
        expect(withGroup({ group: 'rw', others: 'r' }, 'r')).toEqual({ group: 'r', others: 'r' });
    });
});

describe('The rights dialogs', () => {
    let asked: string[];
    let sent: unknown[];
    let closed: unknown[];
    let applied: Observable<unknown>;
    let fixture: ComponentFixture<unknown>;

    const open = <T>(dialog: Type<T>, data: object, info: Observable<unknown>, node: Observable<unknown> = of(null)): void => {
        asked = [];
        sent = [];
        closed = [];
        applied = of(undefined);
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: (answer: unknown) => closed.push(answer) } },
                { provide: MediaService, useValue: {
                    getCollectionInfo: (path: string) => { asked.push(path); return info; },
                    applyPermissions: (id: string, rights: unknown) => { sent.push([id, rights]); return applied; },
                    applyCollectionPermissions: (rights: unknown) => { sent.push(rights); return applied; },
                } },
                { provide: VfsApiService, useValue: { statNode: (path: string) => { asked.push(path); return node; } } },
            ],
        });
        fixture = TestBed.createComponent(dialog);
        fixture.detectChanges();
    };
    const page = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
        [...page().querySelectorAll('button')].find(one => one.textContent?.trim() === label) as HTMLButtonElement;
    const pressed = () => [...page().querySelectorAll('.cms-btn-active')].map(one => one.textContent?.trim());
    const press = (label: string): void => { button(label).click(); fixture.detectChanges(); };
    const pick = (field: string, value: string): void => {
        const select = page().querySelector<HTMLSelectElement>(`select[aria-label="${field}"]`)!;
        select.value = value;
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();
    };

    /** The mode that each size is said to get. */
    const rowModes = () => [...page().querySelectorAll('.perm-variant-row')]
        .map(row => row.querySelector('.perm-mode-chip')?.textContent?.trim().slice(-9) ?? '');
    const WHY = 'The rights of the image were changed, but not those of: small.';
    const refused = throwError(() => new HttpErrorResponse({
        status: 422, error: { type: '/errors/refusal-unreviewed', title: 'Unprocessable Content', status: 422, detail: WHY },
    }));

    const TRIPS = { path: '/media/trips' };
    const info = (dirMode: number | null, more = {}) => of({ ...TRIPS, dirMode, owner: 'anna', canManage: true, ...more });

    it('open a closed collection as it is, whatever preset its name still says', () => {
        open(CollectionPermissionsComponent, TRIPS, info(0o2700, { preset: 'public' }));

        expect(pressed()).toEqual(['Secret']);
        expect(button('Apply').disabled, 'nothing chosen: a file closed on its own stays closed').toBe(true);
        press('Secret');
        press('Apply');
        expect(closed).toEqual(['applied']);
        expect(sent).toEqual([{
            path: '/media/trips', mode: 0o2700, cacheMode: 0o2750, applyToFiles: true, applyRecursive: false, applyToCache: true,
        }]);
    });

    it('give the group of a members collection a look, not a change', () => {
        open(CollectionPermissionsComponent, TRIPS, info(0o2775));

        press('Members');
        press('Apply');

        expect(sent).toEqual([expect.objectContaining({ mode: 0o2750, cacheMode: 0o2755 })]);
        expect(page().textContent).not.toContain('.cache');
    });

    it('change nothing when the rights of the collection could not be read', () => {
        for (const answer of [throwError(() => new Error('400')), info(null)]) {
            open(CollectionPermissionsComponent, TRIPS, answer);

            expect(page().querySelector('[role=alert]')?.textContent).toContain('could not be read');
            expect([button('Apply').disabled, button('Public').disabled]).toEqual([true, true]);
            expect(page().querySelector('select')).toBeNull();
            TestBed.resetTestingModule();
        }
    });

    const ASSET = {
        id: 'a1', path: '/media/trips/sea.jpg', originalFilename: 'sea.jpg', fileSize: 2048, variants: { small: {}, large: {} },
        permissionPreset: null, owner: 'anna',
    };

    it('open a closed image as it is, with the name of its group', () => {
        open(MediaPermissionsComponent, { asset: ASSET }, info(0o2750), of({ mode: '0600', gname: 'media_library' }));

        expect(asked).toEqual(['/media/trips', '/media/trips/sea.jpg']);
        expect(pressed()).toEqual(['Private']);
        expect(page().textContent).toContain('media_library');
        expect(button('Apply').disabled, 'nothing chosen: a size closed on its own stays closed').toBe(true);
        expect(rowModes(), 'nor is a size said to have the rights of the original').toEqual(['', '', '']);
        press('Private');
        expect(rowModes()).toEqual(['rw-------', 'rw-------', 'rw-------']);
        press('Apply');
        expect(closed).toEqual(['applied']);
        expect(sent).toEqual([['a1', { custom: { original: 0o600, small: 0o600, large: 0o600 } }]]);
    });

    it('say whom the group includes, in the words of the server, and nothing where it says nothing', () => {
        const EVERYONE = 'Everyone who is signed in, including customers.';
        const image = of({ mode: '0640', gname: 'user' });

        open(MediaPermissionsComponent, { asset: { ...ASSET, groupDescription: EVERYONE } }, info(0o2750), image);
        expect(page().textContent).toContain(EVERYONE);
        TestBed.resetTestingModule();
        open(CollectionPermissionsComponent, TRIPS, info(0o2750, { groupDescription: EVERYONE }));
        expect(page().textContent).toContain(EVERYONE);

        TestBed.resetTestingModule();
        open(MediaPermissionsComponent, { asset: { ...ASSET, groupDescription: null } }, info(0o2750), image);
        expect(page().textContent).not.toContain('Everyone who is signed in');
        TestBed.resetTestingModule();
        open(CollectionPermissionsComponent, TRIPS, info(0o2750, { groupDescription: null }));
        expect(page().textContent).not.toContain('Everyone who is signed in');
    });

    it('send the rights of an image as modes, for the ones that are ticked', () => {
        open(MediaPermissionsComponent, { asset: ASSET }, info(0o2750), of({ mode: '0644', gname: 'media_library' }));
        const tick = (name: string): void => {
            [...page().querySelectorAll<HTMLElement>('.perm-variant-row')].find(row => row.textContent?.includes(name))!.click();
            fixture.detectChanges();
        };

        press('Members');
        tick('Small');
        expect(rowModes(), 'one not ticked keeps its own').toEqual(['rw-r-----', '', 'rw-r-----']);
        press('Apply');
        expect(sent).toEqual([['a1', { custom: { original: 0o640, large: 0o640 } }]]);

        pick('Others', 'r');
        expect(pressed()).toEqual(['Public']);
        pick('Group', '');
        expect(pressed()).toEqual(['Private']);

        tick('Original');
        tick('Large');
        expect(button('Apply').disabled).toBe(true);
    });

    it('say that everyone may change it, until something is chosen', () => {
        open(MediaPermissionsComponent, { asset: ASSET }, info(0o2750), of({ mode: '0666', gname: 'media_library' }));
        const says = () => page().textContent?.includes('Everyone can change this');

        expect(says()).toBe(true);
        expect(page().querySelector('.perm-mode-octal')?.textContent).toBe('(0666)');
        press('Members');
        expect(says()).toBe(false);
        expect(page().querySelector('.perm-mode-octal')?.textContent).toBe('(0640)');
        TestBed.resetTestingModule();

        open(CollectionPermissionsComponent, TRIPS, info(0o2777));
        expect(says()).toBe(true);
        expect(page().querySelector('.perm-mode-octal')?.textContent).toBe('(02777)');
    });

    it('stay open when Apply is refused, say why, and show the rights as they are by then', () => {
        let mode = 0o600;
        const cases: [Type<unknown>, object, string, string][] = [
            [MediaPermissionsComponent, { asset: ASSET }, 'Members', 'Public'],
            [CollectionPermissionsComponent, TRIPS, 'Members', 'Public'],
        ];
        for (const [dialog, data, chosen, after] of cases) {
            mode = 0o600;
            open(dialog, data, defer(() => of({ ...TRIPS, dirMode: 0o2000 | mode, canManage: true })),
                defer(() => of({ mode: mode.toString(8), gname: 'media_library' })));
            applied = defer(() => { mode = 0o775; return refused; });
            press(chosen);
            press('Apply');

            expect(page().querySelector('[role=alert]')?.textContent).toBe(WHY);
            expect(closed).toEqual([]);
            expect(pressed()).toEqual([after]);
            expect(button('Apply').disabled, 'nothing chosen yet').toBe(true);

            applied = of(undefined);
            press(chosen);
            press('Apply');
            expect(page().querySelector('[role=alert]')).toBeNull();
            expect(sent).toHaveLength(2);
            expect(closed).toEqual(['applied']);
            TestBed.resetTestingModule();
        }
    });

    it('can be applied again as they are when only a part was refused', () => {
        for (const [dialog, data] of [[MediaPermissionsComponent, { asset: ASSET }], [CollectionPermissionsComponent, TRIPS]] as [Type<unknown>, object][]) {
            let mode = 0o600;
            open(dialog, data, defer(() => of({ ...TRIPS, dirMode: 0o2000 | mode, canManage: true })),
                defer(() => of({ mode: mode.toString(8), gname: 'media_library' })));
            applied = defer(() => { mode = dialog === MediaPermissionsComponent ? 0o640 : 0o750; return refused; });
            press('Members');
            press('Apply');

            expect(page().querySelector('[role=alert]')?.textContent).toBe(WHY);
            expect(pressed()).toEqual(['Members']);
            expect(button('Apply').disabled).toBe(false);
            press('Apply');
            expect(sent).toHaveLength(2);
            expect(sent[1]).toEqual(sent[0]);
            TestBed.resetTestingModule();
        }
    });

    it('change nothing when the rights of the image could not be read', () => {
        for (const node of [throwError(() => new Error('403')), of({ mode: '' })]) {
            open(MediaPermissionsComponent, { asset: ASSET }, info(0o2750), node);

            expect(page().querySelector('[role=alert]')?.textContent).toContain('could not be read');
            expect(button('Apply').disabled).toBe(true);
            TestBed.resetTestingModule();
        }
        open(MediaPermissionsComponent, { asset: { ...ASSET, path: null } }, info(0o2750));
        expect(button('Apply').disabled).toBe(true);
        expect(asked).toEqual([]);
    });
});
