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
        expect(widget.previewSrc()).withContext('another value previews itself').toBeNull();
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
