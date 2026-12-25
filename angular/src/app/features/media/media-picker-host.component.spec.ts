import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';

import { MediaPickerHostComponent } from './media-picker-host.component';
import { MediaService } from './media.service';
import { MediaAssetDto } from './media.types';

/**
 * "Insert as plain HTML" writes the src into the saved content as is. A signed
 * display URL there would stop working 15 to 30 minutes later, so the src is
 * the asset's stable URL.
 *
 * The picker is stubbed out of the template: what is under test is the HTML
 * the dialog closes with.
 */
describe('MediaPickerHostComponent plain HTML insert', () => {
    const LS_KEY          = 'mediaPicker.insertMode.anon';
    const SIGNED_ORIGINAL = '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc';
    const STABLE_ORIGINAL = '/api/v1/vfs/files/preview?path=%2Fmedia%2Fprivate%2Fa.png';

    let closed: unknown[];
    let asset:  MediaAssetDto;

    function pick(): string {
        const host = TestBed.createComponent(MediaPickerHostComponent).componentInstance;
        host.onPicked('uuid-1');
        const result = closed[0] as { type: string; html: string };
        expect(result.type).toBe('plain');
        return result.html;
    }

    beforeEach(() => {
        closed = [];
        asset = {
            id:               'uuid-1',
            mimeType:         'image/png',
            originalFilename: 'a.png',
            originalUrl:      SIGNED_ORIGINAL,
            thumbnailUrl:     '/api/v1/vfs/files/signed/n-2?u=1&k=preview&e=2&s=def',
            presetUrls:       {},
            stableUrls:       { original: STABLE_ORIGINAL, thumbnail: null, presets: {} },
        } as unknown as MediaAssetDto;
        try { localStorage.setItem(LS_KEY, 'plain'); } catch { /* ignore */ }

        TestBed.configureTestingModule({
            imports:   [MediaPickerHostComponent],
            providers: [
                { provide: DIALOG_DATA,  useValue: { options: {} } },
                { provide: DialogRef,    useValue: { close: (r: unknown) => closed.push(r) } },
                { provide: MediaService, useValue: { get: () => of(asset) } },
                { provide: Store,        useValue: { selectSnapshot: () => null } },
            ],
        });
        TestBed.overrideComponent(MediaPickerHostComponent, {
            set: { template: '', imports: [] },
        });
    });

    afterEach(() => {
        try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
    });

    it('uses the stable URL as the img src, never the signed display URL', () => {
        const html = pick();

        expect(html).toContain('src="/api/v1/vfs/files/preview?path=%2Fmedia%2Fprivate%2Fa.png"');
        expect(html).not.toContain('/vfs/files/signed/');
    });

    it('answers with the asset when the caller wants one image, whatever was chosen for page content', () => {
        TestBed.overrideProvider(DIALOG_DATA, { useValue: { options: {}, purpose: 'image' } });
        asset = { ...asset, path: '/media/private/a.png', title: 'A cat' };
        TestBed.createComponent(MediaPickerHostComponent).componentInstance.onPicked('uuid-1');

        expect(closed[0]).toMatchObject({ type: 'widget', uuid: 'uuid-1', path: '/media/private/a.png', alt: 'A cat' });
    });

    it('uses the display URL on a server that sends no stableUrls', () => {
        asset = { ...asset, originalUrl: '/media/images/public/a.png', stableUrls: undefined };

        expect(pick()).toContain('src="/media/images/public/a.png"');
    });
});
