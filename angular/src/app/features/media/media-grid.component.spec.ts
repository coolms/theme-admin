import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ContextMenuService, ToastService } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';

import { MediaGridComponent } from './media-grid.component';
import { MediaService } from './media.service';
import { MediaAssetDto } from './media.types';
import { VfsDownloadService } from '../vfs/vfs-download.service';

/**
 * A tile's thumbnail is its display URL. The server leaves it null for a
 * variant the viewer may not read, and a signed one stops working after a
 * while: the tile then shows the kind's icon (never an img with an empty or
 * "null" src), and a failed load is reported so the page can read the list
 * again.
 */
describe('MediaGridComponent thumbnails', () => {
    const SIGNED = '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc';

    let fixture: ComponentFixture<MediaGridComponent>;

    function asset(thumbnailUrl: string | null): MediaAssetDto {
        return {
            id:               'uuid-1',
            mimeType:         'image/png',
            fileSize:         2048,
            status:           'ready',
            originalFilename: 'a.png',
            title:            null,
            thumbnailUrl,
            originalUrl:      null,
            variants:         {},
        } as unknown as MediaAssetDto;
    }

    function mount(assets: MediaAssetDto[]): HTMLElement {
        fixture = TestBed.createComponent(MediaGridComponent);
        fixture.componentRef.setInput('assets', assets);
        fixture.componentRef.setInput('viewMode', 'medium');
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports:   [MediaGridComponent],
            providers: [
                {
                    provide:  MediaService,
                    useValue: {
                        mimeCategory: (m: string) => (m.startsWith('image/') ? 'image' : 'other'),
                        mimeIcon:     () => 'bi-file-earmark-image',
                        assetIcon:    () => 'bi-file-earmark-image',
                    },
                },
                { provide: ContextMenuService, useValue: { open: () => undefined } },
                { provide: ToastService,       useValue: { success: () => undefined, error: () => undefined } },
                { provide: Store,              useValue: { selectSnapshot: () => null } },
                { provide: VfsDownloadService, useValue: { download: () => undefined } },
            ],
        });
    });

    it('renders the kind icon and no img when the display URL is null', () => {
        const el = mount([asset(null)]);

        expect(el.querySelector('.media-tile-thumb img')).toBeNull();
        expect(el.querySelector('.media-tile-icon .bi-file-earmark-image')).not.toBeNull();
        expect(el.innerHTML).not.toContain('src="null"');
    });

    it('renders the display URL as the img src when there is one', () => {
        const el = mount([asset(SIGNED)]);

        expect(el.querySelector('.media-tile-thumb img')?.getAttribute('src')).toBe(SIGNED);
    });

    it('reports a failed thumbnail with its src', () => {
        const el = mount([asset(SIGNED)]);
        const failed: string[] = [];
        fixture.componentInstance.imageFailed.subscribe(src => failed.push(src));

        el.querySelector('.media-tile-thumb img')!.dispatchEvent(new Event('error'));

        expect(failed).toEqual([SIGNED]);
    });
});
