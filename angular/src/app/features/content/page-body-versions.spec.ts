import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { lineRuns, PageBodyVersions } from './page-body-versions';
import { PageService } from './page.service';
import { VfsApiService } from '../vfs/vfs-api.service';

/**
 * Each page editor keeps the versions of the bodies it read itself: two editors of one page never send each other's
 * version. And when a save finds a newer version, the person compares it with their own text line by line.
 */
describe('PageBodyVersions -- each editor names the body versions it read', () => {
    const PAGE = '/api/v1/content/pages';
    const BODY = '/api/v1/vfs/files/content?path=%2Fcontent%2Fdefault%2Fabout%2Fen.dtmpl';
    let http: HttpTestingController;
    let pages: PageService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: VfsApiService, useValue: {} },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: () => ({ apiBase: '/api/v1', vfs: { fileContentUrl: '/api/v1/vfs/files/content?path={path}' } }),
                    },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        pages = TestBed.inject(PageService);
    });

    afterEach(() => http.verify());

    function page(): void {
        http.expectOne(r => r.url === PAGE && r.params.get('id') === 'p1').flush({ member: [{ id: 'p1', vfsPath: '/content/default/about' }] });
    }

    it('two editors of one page each save over the version they read, never the other\'s', () => {
        const first = new PageBodyVersions();
        const second = new PageBodyVersions();

        pages.getContent('p1', 'en', first).subscribe();
        page();
        http.expectOne(BODY).flush({ content: 'hello', contentHash: 'h1' });

        // The second editor reads the body after someone saved it.
        pages.getContent('p1', 'en', second).subscribe();
        page();
        http.expectOne(BODY).flush({ content: 'hello there', contentHash: 'h2' });

        pages.saveContent('p1', 'en', 'mine', first).subscribe({ error: () => undefined });
        page();
        const fromFirst = http.expectOne(r => r.method === 'PUT' && r.urlWithParams === BODY);
        expect(fromFirst.request.headers.get('If-Match')).withContext('the first editor read h1, and says so').toBe('"h1"');
        fromFirst.flush({}, { status: 412, statusText: 'Precondition Failed' });

        pages.saveContent('p1', 'en', 'theirs', second).subscribe();
        page();
        const fromSecond = http.expectOne(r => r.method === 'PUT' && r.urlWithParams === BODY);
        expect(fromSecond.request.headers.get('If-Match')).toBe('"h2"');
        fromSecond.flush({ contentHash: 'h3' });

        expect(first.of('/content/default/about/en.dtmpl')).withContext('a refused save moves no version').toBe('h1');
        expect(second.of('/content/default/about/en.dtmpl')).toBe('h3');
    });
});

describe('lineRuns -- their version and my text, line by line', () => {
    it('keeps the lines both have, and marks the ones taken out and put in', () => {
        expect(lineRuns('a\nb\nc', 'a\nB\nc')).toEqual([
            { op: 'equal', text: 'a' },
            { op: 'delete', text: 'b' },
            { op: 'insert', text: 'B' },
            { op: 'equal', text: 'c' },
        ]);
    });

    it('the same text is one unchanged run; an added tail is put in', () => {
        expect(lineRuns('a\nb', 'a\nb')).toEqual([{ op: 'equal', text: 'a\nb' }]);
        expect(lineRuns('a', 'a\nb\nc')).toEqual([{ op: 'equal', text: 'a' }, { op: 'insert', text: 'b\nc' }]);
    });

    it('texts too long to compare line by line are shown whole, taken out and put in', () => {
        const long = Array.from({ length: 2100 }, (_, i) => `line ${i}`).join('\n');
        const other = Array.from({ length: 2100 }, (_, i) => `row ${i}`).join('\n');
        expect(lineRuns(long, other)).toEqual([{ op: 'delete', text: long }, { op: 'insert', text: other }]);
    });
});
