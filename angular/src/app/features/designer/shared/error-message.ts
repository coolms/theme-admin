import { HttpErrorResponse } from '@angular/common/http';
import { SOMETHING_WENT_WRONG, refusalWords } from '@coolms/core-angular';

/**
 * What a failed call says in the four designer editors (BPMN, DMN table, DRD, state machine), in the server's declared
 * words or the general phrase, never the transport's own text ("Http failure response for ...: 403 Forbidden"), a raw
 * body or a status number.
 *
 *  1. A validation refusal's first field message, or a declared problem's `detail` (core-angular's refusalWords).
 *  2. The decision and deploy controllers' refusal shape `{ "error": "<sentence>" }`, a 4xx only.
 *  3. Anything else from the server, a network failure included: SOMETHING_WENT_WRONG.
 *
 * An error the client threw itself (a native Error) keeps its message: that text is the client's own.
 */
export function errorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
        const words = refusalWords(err);
        if (words !== SOMETHING_WENT_WRONG) return words;
        const body: unknown = err.error;
        if (err.status >= 400 && err.status <= 499 && body !== null && typeof body === 'object' && 'error' in body) {
            const inner = (body as { error?: unknown }).error;
            if (typeof inner === 'string' && inner.trim() !== '') return inner;
        }
        return SOMETHING_WENT_WRONG;
    }
    if (err instanceof Error && err.message !== '') return err.message;
    return SOMETHING_WENT_WRONG;
}
