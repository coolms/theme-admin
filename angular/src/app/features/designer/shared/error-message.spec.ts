import { HttpErrorResponse } from '@angular/common/http';
import { SOMETHING_WENT_WRONG } from '@coolms/core-angular';

import { errorMessage } from './error-message';

function answer(status: number, error: unknown): HttpErrorResponse {
    return new HttpErrorResponse({ status, statusText: 'Status', url: 'http://localhost:8080/api/v1/forms', error });
}

describe('the designer says a failed call in declared words or the general phrase', () => {
    it('never shows the transport text, a raw body or a status number', () => {
        const forbidden = answer(403, null);
        expect(forbidden.message).withContext('the text it must not show').toContain('Http failure response');
        expect(errorMessage(forbidden)).toBe(SOMETHING_WENT_WRONG);
        expect(errorMessage(answer(500, '<html>Fatal error in /srv/app</html>'))).toBe(SOMETHING_WENT_WRONG);
        expect(errorMessage(answer(0, new ProgressEvent('error')))).toBe(SOMETHING_WENT_WRONG);
    });

    it('shows a declared problem in its own words, and an undeclared one never', () => {
        expect(errorMessage(answer(409, { type: '/problems/draft-changed', title: 'Changed', detail: 'Someone saved this draft after you opened it.' })))
            .toBe('Someone saved this draft after you opened it.');
        expect(errorMessage(answer(500, { type: '/errors/500', detail: 'SQLSTATE[42P01]: relation missing' }))).toBe(SOMETHING_WENT_WRONG);
        expect(errorMessage(answer(403, { type: 'about:blank', detail: 'Access Denied.' }))).toBe(SOMETHING_WENT_WRONG);
    });

    it('keeps the deploy refusal sentence, for a refusal only', () => {
        expect(errorMessage(answer(422, { error: 'The decision has no output column.' }))).toBe('The decision has no output column.');
        expect(errorMessage(answer(500, { error: 'Engine\\Storage\\Exception' }))).toBe(SOMETHING_WENT_WRONG);
    });

    it('keeps the message of an error the client threw itself', () => {
        expect(errorMessage(new Error('The diagram has no start event.'))).toBe('The diagram has no start event.');
        expect(errorMessage('a string')).toBe(SOMETHING_WENT_WRONG);
    });

    it('says the general phrase for the engine\'s own errors, never their text', () => {
        expect(errorMessage(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(SOMETHING_WENT_WRONG);
        expect(errorMessage(new SyntaxError('Unexpected token < in JSON at position 0'))).toBe(SOMETHING_WENT_WRONG);
        expect(errorMessage(new RangeError('Maximum call stack size exceeded'))).toBe(SOMETHING_WENT_WRONG);
    });
});
