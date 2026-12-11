import { HttpErrorResponse } from '@angular/common/http';
import { SOMETHING_WENT_WRONG } from '@coolms/core-angular';
import { failureWords } from './failure-words';

/** What a failure says to a person (Dmitry, 2026-12-11): the server's declared words, never the transport's text. */
describe('failureWords', () => {
    const at = 'http://localhost:8080/api/v1/centrifugo/admin/channels';

    it('a refusal the server declared: its words', () => {
        const err = new HttpErrorResponse({
            status: 403, url: at, error: { type: '/errors/identity/wrong-interface', detail: 'This address belongs to the workspace.' },
        });
        expect(failureWords(err)).toBe('This address belongs to the workspace.');
    });

    it('a failure the server declared nothing for: the general phrase, never "Http failure response ..."', () => {
        const err = new HttpErrorResponse({ status: 403, statusText: 'Forbidden', url: at });
        expect(err.message).toContain('Http failure response');
        expect(failureWords(err)).toBe(SOMETHING_WENT_WRONG);
        expect(failureWords(new HttpErrorResponse({ status: 0, url: at }))).toBe(SOMETHING_WENT_WRONG);
    });

    it('the client\'s own error keeps its message; the engine\'s own does not', () => {
        expect(failureWords(new Error('No file was chosen.'))).toBe('No file was chosen.');
        expect(failureWords(new TypeError('x is undefined'))).toBe(SOMETHING_WENT_WRONG);
        expect(failureWords('not an error')).toBe(SOMETHING_WENT_WRONG);
    });
});
