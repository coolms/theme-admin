import { HttpErrorResponse } from '@angular/common/http';
import { SOMETHING_WENT_WRONG, refusalWords } from '@coolms/core-angular';

/** The engine's own error kinds: their message is the program's text, never shown. */
const ENGINE_ERRORS = [TypeError, RangeError, ReferenceError, SyntaxError, EvalError, URIError];

/**
 * What a failed call says in the four designer editors (BPMN, DMN table, DRD, state machine), in the server's declared
 * words or the general phrase, never the transport's own text ("Http failure response for ...: 403 Forbidden"), a raw
 * body or a status number.
 *
 *  1. A validation refusal's first field message, or a declared problem's `detail` (core-angular's refusalWords).
 *  2. The decision and deploy controllers' refusal shape `{ "error": "<sentence>" }`, a 4xx only.
 *  3. Anything else from the server, a network failure included: SOMETHING_WENT_WRONG.
 *
 * An error the client threw itself keeps its message: that text is the client's own. The engine's own errors (a
 * TypeError from a malformed body, a RangeError...) say the general phrase: their text is the program's, not a person's.
 */
/** A reason as a sentence: capitalised and ending in a full stop; empty stays empty. */
export function sentence(reason: string): string {
    const t = reason.trim();
    if (t === '') return '';
    const s = t.charAt(0).toUpperCase() + t.slice(1);
    return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** Why something could not be opened, as the sentence after "... could not be opened.". */
export function openFailure(err: unknown): string {
    return sentence(errorMessage(err));
}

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
    if (err instanceof Error && err.message !== '' && !ENGINE_ERRORS.some((kind) => err instanceof kind)) return err.message;
    return SOMETHING_WENT_WRONG;
}
