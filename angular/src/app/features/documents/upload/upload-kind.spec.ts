import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { DocumentsUploadService } from './documents-upload.service';
import { UploadKindDialogComponent } from './upload-kind-dialog.component';
import { allMayBeTemplates, asksTheQuestion, inspectedFrom, keptAs, placeInWords, type InspectedFile } from './upload-kind';

const file = (name: string, suggested: 'template' | 'document', allowed: boolean, more: Partial<InspectedFile> = {}): InspectedFile => ({
    name, kind: 'word', tags: suggested === 'template' ? 3 : 0, suggested, errors: [],
    asTemplate: { allowed, reason: allowed ? null : 'Only template authors keep templates here.', storedName: name.replace(/\.docx$/, '.dotx'), losses: [] },
    ...more,
});

describe('how an upload\'s files are kept', () => {
    const batch = [file('Offer.docx', 'template', true), file('Notes.docx', 'document', true)];

    it('as suggested, all as documents, or all as templates', () => {
        expect(keptAs(batch, 'suggested')).toEqual({ 'Offer.docx': 'template', 'Notes.docx': 'document' });
        expect(keptAs(batch, 'documents')).toEqual({ 'Offer.docx': 'document', 'Notes.docx': 'document' });
        expect(keptAs(batch, 'templates')).toEqual({ 'Offer.docx': 'template', 'Notes.docx': 'template' });
    });

    it('never a template where the person may not keep one, whatever the choice', () => {
        const refused = [file('Offer.docx', 'template', false)];
        expect(keptAs(refused, 'suggested')).toEqual({ 'Offer.docx': 'document' });
        expect(keptAs(refused, 'templates')).toEqual({ 'Offer.docx': 'document' });
    });

    it('asks only a person who may keep one of them as a template; "all as templates" only when all may be', () => {
        expect(asksTheQuestion([file('a.docx', 'template', false), file('b.docx', 'document', false)])).toBeFalse();
        expect(asksTheQuestion(batch)).toBeTrue();
        expect(allMayBeTemplates(batch)).toBeTrue();
        expect(allMayBeTemplates([...batch, file('c.docx', 'template', false)])).toBeFalse();
    });

    it('says a tag error\'s place in words, and nothing when there is none', () => {
        expect(placeInWords({ part: 'word/document.xml', line: 12, column: 4 })).toBe('in word/document.xml, line 12, column 4');
        expect(placeInWords({ cell: 'B7' })).toBe('cell B7');
        expect(placeInWords(null)).toBe('');
    });

    it('reads the server\'s answer in any envelope, and leaves out what is not a file', () => {
        const one = { name: 'a.docx', suggested: 'document', asTemplate: { allowed: false, storedName: 'a.dotx' } };
        expect(inspectedFrom([one])?.length).toBe(1);
        expect(inspectedFrom({ files: [one, { name: 'x' }] })?.length).toBe(1);
        expect(inspectedFrom({ member: [one] })?.[0].errors).toEqual([]);
        expect(inspectedFrom({ nothing: true })).toBeNull();
    });
});

describe('DocumentsUploadService -- inspect first, then store as chosen', () => {
    let http: HttpTestingController;
    let svc: DocumentsUploadService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        http = TestBed.inject(HttpTestingController);
        svc = TestBed.inject(DocumentsUploadService);
    });
    afterEach(() => http.verify());

    it('a server without the inspection answers null, so the page keeps its former upload', () => {
        let got: unknown = 'unset';
        svc.inspect([new File(['x'], 'a.docx')], '/docs').subscribe(r => (got = r));
        http.expectOne('/api/v1/document/uploads/inspect').flush('', { status: 404, statusText: 'Not Found' });
        expect(got).toBeNull();
    });

    it('any other failure is a failure, not a quiet fallback', () => {
        let failed = false;
        svc.inspect([new File(['x'], 'a.docx')], '/docs').subscribe({ error: () => (failed = true) });
        http.expectOne('/api/v1/document/uploads/inspect').flush('', { status: 500, statusText: 'Server Error' });
        expect(failed).toBeTrue();
    });

    it('sends the folder and every file to inspect, and each file to store with how it is kept', () => {
        svc.inspect([new File(['x'], 'a.docx'), new File(['y'], 'b.docx')], '/docs/hr').subscribe();
        const inspect = http.expectOne('/api/v1/document/uploads/inspect');
        const sent = inspect.request.body as FormData;
        expect(sent.get('folder')).toBe('/docs/hr');
        expect(sent.getAll('files[]').length).toBe(2);
        inspect.flush([]);

        svc.keep(new File(['x'], 'a.docx'), '/docs/hr/', 'template').subscribe();
        const store = http.expectOne('/api/v1/vfs/files/upload');
        const form = store.request.body as FormData;
        expect(form.get('path')).toBe('/docs/hr/a.docx');
        expect(form.get('as')).toBe('template');
        store.flush({});
        expect(form.get('keepBoth')).withContext('only when asked').toBeNull();

        svc.keep(new File(['x'], 'a.docx'), '/docs/hr', 'document', true).subscribe();
        const again = http.expectOne('/api/v1/vfs/files/upload');
        expect((again.request.body as FormData).get('keepBoth')).toBe('1');
        expect((again.request.body as FormData).get('overwrite')).withContext('this path never writes over a file').toBeNull();
        again.flush({});
    });
});

describe('UploadKindDialogComponent -- one question for the batch', () => {
    function opened(files: InspectedFile[]) {
        const close = jasmine.createSpy('close');
        TestBed.configureTestingModule({
            imports: [UploadKindDialogComponent],
            providers: [{ provide: DialogRef, useValue: { close } }, { provide: DIALOG_DATA, useValue: { files } }],
        });
        const f = TestBed.createComponent(UploadKindDialogComponent);
        f.detectChanges();
        return { el: f.nativeElement as HTMLElement, close, f };
    }

    it('shows each file\'s suggestion, its tag errors with their place, and what it would drop', () => {
        const { el } = opened([
            file('Offer.docx', 'template', true, { errors: [{ message: 'Unclosed {{if}}', place: { part: 'word/document.xml', line: 3 } }] }),
            file('Book.xlsx', 'template', true, { asTemplate: { allowed: true, storedName: 'Book.xltx', losses: [{ what: 'charts', count: 2 }] } }),
        ]);
        expect(el.textContent).toContain('Suggested: template');
        expect(el.querySelector('[data-test="upload-error"]')?.textContent).toContain('Unclosed {{if}} (in word/document.xml, line 3)');
        expect(el.querySelector('[data-test="upload-loss"]')?.textContent).toContain('drops 2 charts');
        expect(el.textContent).toContain('still kept, so it can be fixed here');
    });

    it('offers "all as templates" only when every file may be one, and answers with the choice', () => {
        const some = opened([file('a.docx', 'template', true), file('b.docx', 'template', false)]);
        expect(some.el.querySelector('[data-test="choice-templates"]')).toBeNull();
        expect(some.el.textContent).toContain('Only template authors keep templates here.');
        some.el.querySelector<HTMLInputElement>('[data-test="choice-documents"]')!.click();
        some.f.detectChanges();
        some.el.querySelector<HTMLButtonElement>('[data-test="upload-confirm"]')!.click();
        expect(some.close).toHaveBeenCalledOnceWith('documents');
    });
});
