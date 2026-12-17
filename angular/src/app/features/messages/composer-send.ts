import { composerKey } from '@coolms/ui-client';

/** What Send says under the pointer: its key. */
export const SEND_TITLE = 'Send (Ctrl+Enter)';

/**
 * Whether a key in a message's field sends it, by the composer rule of @coolms/ui-client with Enter not sending: Ctrl or
 * Cmd with Enter sends; Enter, alone or with Shift or Alt, is a new line, which the field makes itself. A key while an
 * input method is composing belongs to the composition (keyCode 229 on a browser that does not say so).
 */
export function sendsMessage(event: KeyboardEvent): boolean {
    return composerKey({
        key:         event.key,
        shift:       event.shiftKey,
        mod:         event.ctrlKey || event.metaKey,
        alt:         event.altKey,
        isComposing: event.isComposing || event.keyCode === 229,
    }, false) === 'send';
}
