import { type SendApi, type SendVia } from './email.types';
import { refusalWords } from './server-words';

/** A read that carries no sendApi says nothing about it: not known, as `available: null`. */
const UNKNOWN: SendApi = { available: null, name: null, reason: null };
const known = (api: SendApi | null | undefined): SendApi => api ?? UNKNOWN;

/** The API's name in a sentence: the server's, or a plain one where it names none. */
const apiName = (api: SendApi): string => api.name ?? 'the provider\'s API';

/** Why the API cannot be used for this mailbox, in words, with what can be done about it; null when it can. */
export function sendApiWhyNot(read?: SendApi | null): string | null {
    const api = known(read);
    if (api.available !== false) return null;
    switch (api.reason) {
        case 'not_enabled':
            // Switched off on the installation's own OAuth app, outside CoolMS: nothing here to link to.
            return `Your administrator has not enabled sending through ${apiName(api)} for this installation.`;
        case 'no_consent':
            return `Reconnect this mailbox to allow sending through ${apiName(api)}.`;
        default:
            return 'This mail server has no sending API; mail goes by SMTP.';
    }
}

/** The choices, as the select shows them: API only where it may be chosen (or is already the choice). */
export function sendViaChoices(read: SendApi | null | undefined, current: SendVia): { value: SendVia; label: string; disabled: boolean }[] {
    const api = known(read);
    return [
        { value: 'auto', label: 'Auto', disabled: false },
        { value: 'api', label: api.name === null ? 'API' : `API (${api.name})`, disabled: api.available === false && current !== 'api' },
        { value: 'smtp', label: 'SMTP', disabled: false },
    ];
}

/** What the chosen way does for this mailbox, in a sentence. Not learned yet is said, never taken for yes. */
export function sendViaHint(via: SendVia, read?: SendApi | null): string {
    const api = known(read);
    const name = apiName(api);
    switch (via) {
        case 'smtp':
            return 'Mail goes by SMTP only.';
        case 'api':
            return api.available === false
                ? `Mail goes through ${name} only, which cannot be used now: ${sendApiWhyNot(api)}`
                : `Mail goes through ${name} only. A send it does not take fails; it never goes by SMTP instead.`;
        case 'auto':
            if (api.available === false) return `Mail goes by SMTP. ${sendApiWhyNot(api)}`;
            if (api.available === null) return `Mail goes through ${name} if it can be used, else by SMTP. Whether it can is not checked yet: the first send finds out.`;
            return `Mail goes through ${name}, or by SMTP if ${name} cannot be used for this mailbox. A message refused one way is never sent the other.`;
    }
}

/**
 * Why a send or a reply failed: the server's detail as given (one line for the person, the provider's own reason
 * included where it refused), or the one generic sentence for an undeclared problem or a lost connection.
 */
export function sendFailureText(error: unknown): string {
    return refusalWords(error);
}
