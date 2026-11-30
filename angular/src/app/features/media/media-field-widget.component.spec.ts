import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { MediaFieldWidgetComponent } from './media-field-widget.component';
import { MediaService } from './media.service';
import { MediaAssetDto } from './media.types';

/**
 * The `image` field widget stores a URL into the field value (and so into a
 * page's og:image). For a non-public file the asset's display URLs are signed
 * and stop working after a while, so what is stored is the never-expiring
 * `stableUrls.original`; the display URL only previews the pick.
 *
 * The picker is stubbed out of the template: what is under test is which URL
 * the widget hands to valueChange.
 */
describe('MediaFieldWidgetComponent', () => {
    const SIGNED_ORIGINAL  = '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc';
    const SIGNED_THUMBNAIL = '/api/v1/vfs/files/signed/n-2?u=1&k=preview&e=2&s=def';
    const STABLE_ORIGINAL  = '/api/v1/vfs/files/preview?path=%2Fmedia%2Fprivate%2Fa.png';

    let fixture: ComponentFixture<MediaFieldWidgetComponent>;
    let widget:  MediaFieldWidgetComponent;
    let stored:  unknown[];
    let asset:   MediaAssetDto;

    function mount(): void {
        stored = [];
        fixture = TestBed.createComponent(MediaFieldWidgetComponent);
        fixture.componentRef.setInput('valueChange', (v: unknown) => stored.push(v));
        fixture.detectChanges();
        widget = fixture.componentInstance;
    }

    beforeEach(() => {
        asset = {
            id:           'uuid-1',
            mimeType:     'image/png',
            originalUrl:  SIGNED_ORIGINAL,
            thumbnailUrl: SIGNED_THUMBNAIL,
            stableUrls:   { original: STABLE_ORIGINAL, thumbnail: '/api/v1/vfs/files/preview?path=%2Fthumb.webp', presets: {} },
        } as unknown as MediaAssetDto;

        TestBed.configureTestingModule({
            imports:   [MediaFieldWidgetComponent],
            providers: [{ provide: MediaService, useValue: { get: () => of(asset) } }],
        });
        TestBed.overrideComponent(MediaFieldWidgetComponent, {
            set: { template: '', imports: [] },
        });
    });

    it('stores stableUrls.original, never the signed originalUrl', () => {
        mount();
        widget.onPick('uuid-1');

        expect(stored).toEqual([STABLE_ORIGINAL]);
    });

    it('previews the pick through its display URL while the value is the one it stored', () => {
        mount();
        widget.onPick('uuid-1');
        fixture.componentRef.setInput('value', STABLE_ORIGINAL);

        expect(widget.previewSrc()).toBe(SIGNED_THUMBNAIL);

        fixture.componentRef.setInput('value', '/media/other.png');
        expect(widget.previewSrc()).withContext('another value, no display URL map: the value itself').toBe('/media/other.png');
    });

    describe('the display URL map in config.displayUrls', () => {
        const SIGNED_FOR_VIEWER = '/api/v1/vfs/files/signed/n-9?u=1&k=preview&e=3&s=xyz';

        it('previews the map entry for the stored value, never the stored private URL', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: { [STABLE_ORIGINAL]: SIGNED_FOR_VIEWER } });
            fixture.componentRef.setInput('value', STABLE_ORIGINAL);

            expect(widget.previewSrc()).toBe(SIGNED_FOR_VIEWER);
        });

        it('previews the stored value itself when the server sends no map', () => {
            mount();
            fixture.componentRef.setInput('config', {});
            fixture.componentRef.setInput('value', STABLE_ORIGINAL);

            expect(widget.previewSrc()).toBe(STABLE_ORIGINAL);
        });

        it('shows the placeholder when the map has no entry for the value', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: { '/media/other.png': '/media/other.png' } });
            fixture.componentRef.setInput('value', STABLE_ORIGINAL);

            expect(widget.previewSrc()).withContext('an unreadable or gone file draws no image').toBeNull();
        });

        it('reads an empty map sent as a list as a map with no entries', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: [] });
            fixture.componentRef.setInput('value', STABLE_ORIGINAL);

            expect(widget.previewSrc()).toBeNull();
        });

        it('draws an outside image URL as stored: it is no file of ours, so the map need not name it', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: { '/media/other.png': '/media/other.png' } });
            fixture.componentRef.setInput('value', 'https://cdn.example.test/cover.jpg');

            expect(widget.previewSrc()).toBe('https://cdn.example.test/cover.jpg');
        });

        it('draws a public path as stored when the map has no entry for it (the map names only some public kinds)', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: { '/media/other.png': '/media/other.png' } });
            fixture.componentRef.setInput('value', '/media/scans/plan.tiff');

            expect(widget.previewSrc()).toBe('/media/scans/plan.tiff');
        });

        it('the just-picked display URL wins over a map that does not know the pick yet', () => {
            mount();
            fixture.componentRef.setInput('config', { displayUrls: {} });
            widget.onPick('uuid-1');
            fixture.componentRef.setInput('value', STABLE_ORIGINAL);

            expect(widget.previewSrc()).toBe(SIGNED_THUMBNAIL);
            expect(stored).withContext('the stored value stays the stable URL').toEqual([STABLE_ORIGINAL]);
        });
    });

    it('falls back to the display URL on a server that sends no stableUrls', () => {
        asset = { ...asset, originalUrl: '/media/images/public/a.png', stableUrls: undefined };
        mount();
        widget.onPick('uuid-1');

        expect(stored).toEqual(['/media/images/public/a.png']);
    });

    it('stores nothing when the viewer may read no variant', () => {
        asset = { ...asset, originalUrl: null, thumbnailUrl: null, stableUrls: { original: null, thumbnail: null } };
        mount();
        widget.onPick('uuid-1');

        expect(stored).toEqual([]);
    });
});
