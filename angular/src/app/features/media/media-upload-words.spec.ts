import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { SOMETHING_WENT_WRONG } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { throwError } from 'rxjs';

import { MediaService } from './media.service';
import { UploadProgress } from './media.types';

const URL = '/api/v1/vfs/files/binary';

/** What an upload that failed like this says. */
function said(failure: HttpErrorResponse): string | undefined {
    TestBed.configureTestingModule({
        providers: [
            { provide: Store, useValue: { selectSnapshot: () => ({ vfs: { binaryWriteUrl: URL } }) } },
            { provide: HttpClient, useValue: { request: () => throwError(() => failure) } },
        ],
    });
    const answers: UploadProgress[] = [];
    TestBed.inject(MediaService).upload(new File(['a'], 'a.png'), '/media/images/public').subscribe((one) => answers.push(one));

    expect(answers.map((one) => one.status), 'the subject: it is told as a failure').toEqual(['error']);

    return answers[0].error;
}

describe('An upload to the media library that failed', () => {
    it('says the general sentence when no answer came, never the text of the transport', () => {
        const lost = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error', url: URL });

        expect(lost.message, 'the subject: this is what stood there').toContain('Http failure response');
        expect(said(lost)).toBe(SOMETHING_WENT_WRONG);
    });

    it('says the sentence of the server when it refused', () => {
        const refused = new HttpErrorResponse({
            status: 409,
            url: URL,
            error: { type: '/errors/vfs/already-exists', detail: 'A file with this name is already here.' },
        });

        expect(said(refused)).toBe('A file with this name is already here.');
    });
});
