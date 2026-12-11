import { provideHttpClient, HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { DocumentSaveAsService, extensionOf, isNameTaken, keepBothName, refusalOf, saveAsOf, savedName } from './save-as';

/** Save as template / Save as document (Dmitry, 2026-12-11): the other Office form, beside the source. */
describe('Save as template or as document', () => {
    it('offers the other form of an Office file only', () => {
        expect(saveAsOf('/docs/Offer.docx')).toBe('template');
        expect(saveAsOf('/docs/Book.XLSX')).toBe('template');
        expect(saveAsOf('/docs/Deck.potx')).toBe('document');
        expect(saveAsOf('/docs/Scan.pdf')).toBeNull();
        expect(saveAsOf('/docs/page.dtmpl')).toBeNull();
        expect(extensionOf('/docs/no-extension')).toBe('');
    });

    it('names the new file by the other extension, and keeps both as "Name (n)"', () => {
        expect(savedName('/docs/hr/Offer.docx', 'template')).toBe('Offer.dotx');
        expect(savedName('/docs/hr/Offer.dotx', 'document')).toBe('Offer.docx');
        expect(savedName('/docs/Deck.pptx', 'template')).toBe('Deck.potx');
        expect(savedName('/docs/Offer.docx', 'document')).withContext('a document has no document form').toBeNull();
        expect(keepBothName('Offer.dotx', 2)).toBe('Offer (2).dotx');
        expect(keepBothName('Offer.v2.dotx', 3)).toBe('Offer.v2 (3).dotx');
    });

    it('reads the server\'s sentence, and a 409 as a taken name', () => {
        const refused = new HttpErrorResponse({ status: 403, error: { status: 403, detail: 'You may not add files to this folder.' } });
        expect(refusalOf(refused)).toBe('You may not add files to this folder.');
        expect(refusalOf(new HttpErrorResponse({ status: 500 }))).toBe('Something went wrong. Try again.');
        expect(isNameTaken(new HttpErrorResponse({ status: 409 }))).toBeTrue();
        expect(isNameTaken(refused)).toBeFalse();
    });

    it('sends the path and the form, and a name only to keep both', () => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        const http = TestBed.inject(HttpTestingController);
        const api = TestBed.inject(DocumentSaveAsService);
        api.saveAs('/docs/Offer.docx', 'template').subscribe();
        const first = http.expectOne('/api/v1/document/files/save-as');
        expect(first.request.method).toBe('POST');
        expect(first.request.body).toEqual({ path: '/docs/Offer.docx', as: 'template' });
        first.flush({ path: '/docs/Offer.dotx', name: 'Offer.dotx' }, { status: 201, statusText: 'Created' });
        api.saveAs('/docs/Offer.docx', 'template', 'Offer (2).dotx').subscribe();
        expect(http.expectOne('/api/v1/document/files/save-as').request.body).toEqual({ path: '/docs/Offer.docx', as: 'template', name: 'Offer (2).dotx' });
        http.verify();
    });
});
