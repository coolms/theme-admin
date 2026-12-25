import { Dialog } from '@angular/cdk/dialog';
import { Injector } from '@angular/core';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import type { EditorActionContext } from '@coolms/editor-angular';

import type { MediaPickerHostData, MediaPickerHostResult } from '../media-picker-host.component';
import { OpenMediaPickerHandler } from './open-media-picker.handler';

/**
 * A page refers to a picture of the library; a document holds the picture itself, or its file is saved without it.
 */
describe('OpenMediaPickerHandler', () => {
    const PICKED: MediaPickerHostResult = {
        type: 'widget', uuid: 'uuid-1', size: 'medium', kind: 'image', mime: 'image/webp', path: '/media/a b.webp',
        previewUrl: '/api/v1/vfs/files/signed/n-1?s=abc', alt: 'A cat', width: 800, height: 600, align: null, caption: null,
    };
    let opened: MediaPickerHostData[];
    let done:   unknown[][];
    let gone:   boolean;

    async function choose(result: MediaPickerHostResult | null, nodes: Record<string, unknown>): Promise<void> {
        opened = [];
        done = [];
        const chain = new Proxy({}, {
            get: (_target, name) => (...given: unknown[]): unknown => {
                done.push([name, ...given]);
                return chain;
            },
        });
        const injector = Injector.create({ providers: [
            { provide: Dialog, useValue: { open: (_component: unknown, { data }: { data: MediaPickerHostData }) => { opened.push(data); return { closed: of(result) }; } } },
            { provide: Store,  useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
        ] });
        const editor = { schema: { nodes }, chain: () => chain, isDestroyed: gone };
        await new OpenMediaPickerHandler().execute({}, { editor, injector } as unknown as EditorActionContext);
    }

    beforeEach(() => { gone = false; });

    it('puts the original itself into a document, and offers images only there', async () => {
        await choose(PICKED, { image: {}, mediaWidget: {} });

        expect([opened[0].purpose, opened[0].options.accept]).toEqual(['image', 'image/*']);
        expect(done).toEqual([['focus'], ['insertPicture', '/api/v1/vfs/files/preview?path=%2Fmedia%2Fa%20b.webp', 'A cat'], ['run']]);
    });

    it('takes the shown address where the file is not known, and none at all is still asked, so that it is said', async () => {
        await choose({ ...PICKED, path: null }, { image: {} });
        expect(done[1]).toEqual(['insertPicture', PICKED.previewUrl, 'A cat']);
        await choose({ ...PICKED, path: null, previewUrl: null, alt: null }, { image: {} });
        expect(done[1]).toEqual(['insertPicture', '', null]);
    });

    it('puts nothing else into a document, nor into one that was closed meanwhile', async () => {
        await choose({ type: 'plain', html: '<img src="/a.png">' }, { image: {} });
        expect(done).toEqual([]);
        await choose(null, { image: {} });
        expect(done).toEqual([]);
        gone = true;
        await choose(PICKED, { image: {} });
        expect(done).toEqual([]);
    });

    it('refers to the asset in page content, as before', async () => {
        await choose(PICKED, { mediaWidget: {} });

        expect([opened[0].purpose, opened[0].options.accept]).toEqual([undefined, '*']);
        expect(done.map(([name]) => name)).toEqual(['focus', 'insertMedia', 'run']);
        expect(done[1][1]).toMatchObject({ uuid: 'uuid-1', size: 'medium', width: 800, height: 600 });
    });
});
