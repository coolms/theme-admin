import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';

import { VfsDownloadService } from './vfs-download.service';

/**
 * A download is never a navigation to a token-only endpoint: the signed link is asked for with the token,
 * and the browser goes to the URL it answers. A file this user may not read answers 404 and the browser
 * goes nowhere.
 */
describe('VfsDownloadService', () => {
    const SIGNED = '/api/v1/vfs/files/signed/n-1?u=1&k=download&e=2&s=abc';
    let http: HttpTestingController;
    let downloads: VfsDownloadService;
    let opened: string[];

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        downloads = TestBed.inject(VfsDownloadService);
        opened = [];
        vi.spyOn(downloads, 'open').mockImplementation((url: string) => { opened.push(url); });
    });

    afterEach(() => http.verify());

    it('asks for the download link of the path, then goes to the URL it answers', () => {
        let done = false;
        downloads.download('/docs/plan v2.pdf').subscribe(() => (done = true));

        const req = http.expectOne(r => r.url === '/api/v1/vfs/files/download-link');
        expect(req.request.method).toBe('GET');
        expect(req.request.params.get('path')).toBe('/docs/plan v2.pdf');
        expect(opened, 'nothing opens before the link answers').toEqual([]);

        req.flush({ url: SIGNED });

        expect(opened).toEqual([SIGNED]);
        expect(done).toBe(true);
    });

    it('goes nowhere and fails when the file may not be read (404)', () => {
        let failed: unknown = null;
        downloads.download('/home/someone/secret.pdf').subscribe({ error: e => (failed = e) });

        http.expectOne(r => r.url === '/api/v1/vfs/files/download-link')
            .flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });

        expect(opened).toEqual([]);
        expect(failed).not.toBeNull();
    });

    it('goes nowhere when the answer holds no URL', () => {
        let failed: unknown = null;
        downloads.download('/docs/a.pdf').subscribe({ error: e => (failed = e) });

        http.expectOne(r => r.url === '/api/v1/vfs/files/download-link').flush({});

        expect(opened).toEqual([]);
        expect(failed).not.toBeNull();
    });
});
