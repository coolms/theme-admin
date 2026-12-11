import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { MediaService } from './media.service';

/**
 * The Media Library shows the icon the file-kind catalogue declares (Dmitry, 2026-11-30: each kind declares its icon
 * once, every surface shows the same one). An asset whose kind the server names reads it from the theme config's
 * table; one without (an older server, or a kind the table does not hold) keeps the icon by its type.
 */
describe('MediaService -- an asset\'s icon is its kind\'s', () => {
    function service(): MediaService {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), {
                provide: Store,
                useValue: { selectSnapshot: () => ({ fileKinds: { kinds: [
                    { id: 'pdf', label: 'PDF document', icon: 'file-earmark-richtext', badge: null, badgeLabel: null },
                    { id: 'raster-image', label: 'Image', icon: 'file-earmark-image', badge: null, badgeLabel: null },
                ] } }) },
            }],
        });
        return TestBed.inject(MediaService);
    }

    it('the kind the server names: the catalogue\'s icon, not the one by type', () => {
        expect(service().assetIcon({ fileKind: 'pdf', mimeType: 'application/pdf' })).toBe('bi-file-earmark-richtext');
    });

    it('the control: no kind named, the icon by type as before', () => {
        expect(service().assetIcon({ mimeType: 'application/pdf' })).toBe('bi-file-earmark-pdf');
    });

    it('a kind the table does not hold: the icon by type, never a blank', () => {
        expect(service().assetIcon({ fileKind: 'unheard-of', mimeType: 'image/png' })).toBe('bi-file-earmark-image');
    });
});
