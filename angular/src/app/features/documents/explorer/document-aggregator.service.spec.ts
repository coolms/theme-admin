import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { DocumentAggregatorService } from './document-aggregator.service';

/**
 * The upload call's multipart body: the file and its folder, and nothing else.
 */
describe('DocumentAggregatorService upload', () => {
    let service: DocumentAggregatorService;
    let httpMock: HttpTestingController;

    const UPLOAD_URL = '/api/v1/document/templates/upload';

    function upload(): FormData {
        const file = new File(['x'], 'invoice.xlsx');
        service.uploadTemplate(file, '/docs/').subscribe();

        const request = httpMock.expectOne(UPLOAD_URL);
        const body: unknown = request.request.body;
        request.flush({});
        if (!(body instanceof FormData)) throw new Error('the upload must be multipart');

        return body;
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule],
            providers: [DocumentAggregatorService],
        });
        service = TestBed.inject(DocumentAggregatorService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => httpMock.verify());

    it('sends the file and its folder, and asks for no second copy in another format', () => {
        const body = upload();

        expect(body.get('file')).toBeInstanceOf(File);
        expect(body.get('folderPath')).toBe('/docs/');
        expect([...body.keys()]).toEqual(['file', 'folderPath']);
    });
});
