import { failureWords } from '../../../shared/failure-words';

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

/** What a failed call says in the designer editors: the admin's one rule, failureWords. */
export const errorMessage = failureWords;
