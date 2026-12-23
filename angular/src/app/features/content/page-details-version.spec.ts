import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { ToastService } from '@coolms/ui-angular';
import { ContentFieldPanelsComponent } from './content-field-panels.component';
import { etagVersion, PageDetailsVersion } from './page-details-version';
import { PageSizeService } from './page-size.service';

/**
 * One page's details (its package's stored extras) are saved by three parts of the page editor: the sections, the
 * Fields panel and the page size. They name one version: each save names the one the save before it wrote, a refusal
 * stops them all, and nothing is ever saved over a newer version without the person reloading.
 */
describe('PageDetailsVersion -- one version of a page\'s details for every part that saves them', () => {
    const refusal = (status: number) => new HttpErrorResponse({ status, statusText: String(status) });

    it('the first read sets the version; each save names the one the save before it wrote', () => {
        const d = new PageDetailsVersion();
        expect(d.forSave(), 'nothing read: nothing saved').toBeNull();
        d.read('m1');
        d.read('m1');
        expect(d.forSave()).toBe('m1');
        d.wrote('m2');
        expect(d.forSave()).toBe('m2');
    });

    it('two reads naming different versions count as saved elsewhere: no part saves', () => {
        const d = new PageDetailsVersion();
        d.read('m1');
        d.read('m3');
        expect(d.conflict()).toBe('changed');
        expect(d.forSave()).toBeNull();
    });

    it('a 412 or a 404 stops every save until a reload; another error does not', () => {
        const d = new PageDetailsVersion();
        d.read('m1');
        expect(d.refused(refusal(500))).toBe(false);
        expect(d.forSave()).toBe('m1');
        expect(d.refused(refusal(412))).toBe(true);
        expect(d.conflict()).toBe('changed');
        expect(d.forSave()).toBeNull();

        const gone = new PageDetailsVersion();
        gone.read('m1');
        gone.refused(refusal(404));
        expect(gone.conflict()).toBe('deleted');
    });

    it('a reload forgets the version and the refusal, and asks every part to read again', () => {
        const d = new PageDetailsVersion();
        d.read('m1');
        d.refused(refusal(412));
        const before = d.reloads();
        d.reload();
        expect(d.conflict()).toBeNull();
        expect(d.forSave()).toBeNull();
        expect(d.reloads()).toBe(before + 1);
        d.read('m7');
        expect(d.forSave()).toBe('m7');
    });

    it('reads the version from an ETag, strong or weak', () => {
        expect(etagVersion('"m2"')).toBe('m2');
        expect(etagVersion('W/"m2"')).toBe('m2');
        expect(etagVersion(null)).toBeNull();
        expect(etagVersion('""')).toBeNull();
    });
});

describe('The Fields panel and the page size save over the version of the page\'s details', () => {
    const PATH = '/content/default/post';
    const FIELDS_READ = '/api/v1/content/field-panels?path=%2Fcontent%2Fdefault%2Fpost';
    const WRITE = '/api/v1/vfs/files?path=%2Fcontent%2Fdefault%2Fpost';
    let http: HttpTestingController;
    let details: PageDetailsVersion;

    beforeEach(() => {
        details = new PageDetailsVersion();
        TestBed.configureTestingModule({
            imports: [ContentFieldPanelsComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: PageDetailsVersion, useValue: details },
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    function fieldsOpened(version: string) {
        const f = TestBed.createComponent(ContentFieldPanelsComponent);
        f.componentRef.setInput('path', PATH);
        f.componentRef.setInput('embedded', true);
        f.detectChanges();
        http.expectOne(FIELDS_READ).flush({
            path: PATH,
            panels: [{ group: 'seo', label: 'SEO', fields: [{ name: 'summary', type: 'text', label: 'Summary', locked: false }] }],
            values: { summary: 'Theirs' },
            version,
        });
        f.detectChanges();
        return f;
    }

    it('the fields save names the version read, and the page size the one the fields save wrote', () => {
        const f = fieldsOpened('m1');
        f.componentInstance.onChange('summary', 'Mine');
        f.componentInstance.save$().subscribe({ error: () => undefined });
        const fields = http.expectOne(WRITE);
        expect(fields.request.headers.get('If-Match')).toBe('"m1"');
        fields.flush({}, { headers: { ETag: '"m2"' } });

        const size = TestBed.inject(PageSizeService);
        size.save(PATH, 'a4', null, details.forSave()!).subscribe(v => details.wrote(v));
        const sized = http.expectOne(WRITE);
        expect(sized.request.headers.get('If-Match'), 'one version for the node, moved by the fields save').toBe('"m2"');
        sized.flush({}, { headers: { ETag: '"m3"' } });
        expect(details.forSave()).toBe('m3');
    });

    it('a fields save refused 412 stops the next save of any part, without sending it', () => {
        const f = fieldsOpened('m1');
        f.componentInstance.onChange('summary', 'Mine');
        f.componentInstance.save$().subscribe({ error: () => undefined });
        http.expectOne(WRITE).flush({}, { status: 412, statusText: 'Precondition Failed' });
        expect(details.conflict()).toBe('changed');

        f.componentInstance.onChange('summary', 'Mine, again');
        let refused = false;
        f.componentInstance.save$().subscribe({ error: () => (refused = true) });
        http.expectNone(WRITE);
        expect(refused).toBe(true);
    });

    it('a reload reads the fields again, in place of the edits, under the version read now', () => {
        const f = fieldsOpened('m1');
        f.componentInstance.onChange('summary', 'Mine');
        f.componentInstance.save$().subscribe({ error: () => undefined });
        http.expectOne(WRITE).flush({}, { status: 412, statusText: 'Precondition Failed' });

        details.reload();
        f.detectChanges();
        http.expectOne(FIELDS_READ).flush({ path: PATH, panels: [], values: { summary: 'Newer' }, version: 'm9' });
        expect(f.componentInstance.fieldValue('summary')).toBe('Newer');
        expect(details.forSave()).toBe('m9');
    });

    it('a field changed while the save ran stays unsaved, and the next save sends it', () => {
        const f = fieldsOpened('m1');
        f.componentInstance.onChange('summary', 'Mine');
        f.componentInstance.save$().subscribe();
        const first = http.expectOne(WRITE);
        f.componentInstance.onChange('summary', 'Mine, and more');
        first.flush({}, { headers: { ETag: '"m2"' } });
        expect(f.componentInstance.dirty()).toBe(true);
        expect(f.componentInstance.fieldValue('summary')).toBe('Mine, and more');

        f.componentInstance.save$().subscribe();
        const second = http.expectOne(WRITE);
        expect(JSON.stringify(second.request.body)).toContain('Mine, and more');
        second.flush({}, { headers: { ETag: '"m3"' } });
        expect(f.componentInstance.dirty()).toBe(false);
    });
});
