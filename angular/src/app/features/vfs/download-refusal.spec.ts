import { HttpErrorResponse } from '@angular/common/http';

import { DOWNLOAD_DENIED, DOWNLOAD_EXPIRED, downloadRefusal } from './download-refusal';

describe('downloadRefusal: what a refused download says', () => {
    const problem = (status: number, type?: string) =>
        new HttpErrorResponse({ status, error: type === undefined ? null : { type, title: 'x' } });

    it('an expired link, named by its problem type, says so and how to get a new one', () => {
        expect(downloadRefusal(problem(410, '/errors/vfs/signed-url-expired'))).toBe(DOWNLOAD_EXPIRED);
        expect(DOWNLOAD_EXPIRED).toBe('This download link has expired. Open the file again to get a new one.');
    });

    it('no access, a gone file, an untyped answer or no answer at all: the person has no access', () => {
        expect(downloadRefusal(problem(403, '/errors/vfs/file-access-denied'))).toBe(DOWNLOAD_DENIED);
        expect(downloadRefusal(problem(404, 'about:blank'))).toBe(DOWNLOAD_DENIED);
        expect(downloadRefusal(problem(0))).toBe(DOWNLOAD_DENIED);
        expect(downloadRefusal(new Error('No download link'))).toBe(DOWNLOAD_DENIED);
        expect(DOWNLOAD_DENIED).toBe("You don't have access to this file.");
    });

    it('a 410 with no problem type is still an expired link; a typed 403 never is', () => {
        expect(downloadRefusal(problem(410))).toBe(DOWNLOAD_EXPIRED);
        expect(downloadRefusal(problem(403, '/errors/vfs/signed-url-expired'.replace('expired', 'x')))).toBe(DOWNLOAD_DENIED);
    });
});
