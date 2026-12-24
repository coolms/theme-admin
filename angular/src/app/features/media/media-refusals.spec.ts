import { HttpErrorResponse } from '@angular/common/http';
import { signal, type DestroyRef } from '@angular/core';
import { of, throwError } from 'rxjs';

import { VfsResourceMetaDialogComponent } from '../vfs/dialogs/vfs-resource-meta-dialog.component';
import { CollectionDetailComponent } from './collection-detail.component';
import { MediaDetailComponent } from './media-detail.component';
import { MediaLibraryPage } from './media-library.page';
import { MoveToDialogComponent } from './move-to-dialog.component';

const WHY = 'The rights of the image were changed, but not those of: small.';

const refused = () => throwError(() => new HttpErrorResponse({
    status: 422,
    error: { type: '/errors/refusal-unreviewed', title: 'Unprocessable Content', status: 422, detail: WHY },
}));

/** Every change a person asks for here and the server refuses is answered in the server's words. */
describe('Media: a refused change says why', () => {
    let said: { message: string; title?: string }[];
    let closed: unknown[];

    /** A dialog without its template: its own methods over the parts they read. */
    const built = <T extends object>(type: { prototype: T }, fields: object): T => Object.assign(
        Object.create(type.prototype) as T,
        {
            destroyRef: { onDestroy: () => () => undefined, destroyed: false } as unknown as DestroyRef,
            dialogRef: { close: (answer: unknown) => closed.push(answer) },
            toast: { error: (message: string, title?: string) => said.push({ message, title }) },
        },
        fields,
    );

    beforeEach(() => {
        said = [];
        closed = [];
    });

    it('a move, and a folder made for it', () => {
        const moving = signal(false);
        const showNew = signal(true);
        const dialog = built(MoveToDialogComponent, {
            moving, showNew, selected: signal('/media/other'), currentDir: () => '/media/trips', data: { asset: { id: 'a' } },
            svc: { move: refused }, vfsApi: { mkdir: refused },
        });

        dialog.move();
        dialog.createAndSelect('new');

        expect(said.map(one => one.message)).toEqual([WHY, WHY]);
        expect(moving()).toBe(false);
        expect(showNew()).toBe(true);
        expect(closed).toEqual([]);
    });

    it('the details of an image and of a collection, and thumbnails made again', () => {
        const saving = signal(false);
        const value = { value: 'typed' };
        const fields = {
            saving, loading: () => false, localeLoading: () => false, asset: () => ({ id: 'a' }), path: () => '/media/trips', titleControl: value, descriptionControl: value,
            tagsControl: { value: [] }, focalX: () => 0.5, focalY: () => 0.5, activeLocale: () => 'en',
            svc: { update: refused, updateNodeMeta: refused, regenerate: refused },
        };
        const image = built(MediaDetailComponent, fields);
        image.save();
        image.regenerate();
        built(CollectionDetailComponent, fields).save();

        expect(said.map(one => one.message)).toEqual([WHY, WHY, WHY]);
        expect(saving()).toBe(false);
    });

    it('the description of a resource', () => {
        const saving = signal(false);
        const dialog = built(VfsResourceMetaDialogComponent, {
            saving, node: { path: '/media/trips', permissions: { write: true } }, description: 'typed',
            store: { selectSnapshot: () => ({ apiBase: '/api/v1' }) }, http: { patch: refused },
        });

        dialog.save();

        expect(said.map(one => one.message)).toEqual([WHY]);
        expect(saving()).toBe(false);
        expect(closed).toEqual([]);
    });

    describe('deleting', () => {
        const files = [{ id: 'a', originalFilename: 'a.png' }, { id: 'b', originalFilename: 'b.png' }];
        const page = (refusedIds: string[]) => {
            const state = { selectedIds: signal(['a', 'b']), activeAsset: signal<{ id: string } | null>({ id: 'b' }) };
            const library = built(MediaLibraryPage, {
                state,
                confirmSvc: { confirmDelete: () => of(true), open: () => of(true) },
                svc: { delete: (id: string) => refusedIds.includes(id) ? refused() : of(undefined) },
                resetAndLoad: () => undefined,
            }) as unknown as { deleteAssets(assets: typeof files): void };
            return { state, library };
        };

        it('leaves what was refused selected and open, and says how many and why', () => {
            const { state, library } = page(['b']);

            library.deleteAssets(files);

            expect(said).toEqual([{ message: WHY, title: '1 of 2 files not deleted' }]);
            expect(state.selectedIds()).toEqual(['b']);
            expect(state.activeAsset()).toEqual({ id: 'b' });
        });

        it('says nothing when all are deleted', () => {
            const { state, library } = page([]);

            library.deleteAssets(files);

            expect(said).toEqual([]);
            expect(state.selectedIds()).toEqual([]);
            expect(state.activeAsset()).toBeNull();
        });
    });
});
