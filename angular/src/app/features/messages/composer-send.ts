import { composerKey, type ComposerFieldNow, type ComposerKeyAction } from '@coolms/ui-client';

/** What Send says under the pointer: the key that sends, whether the formatting bar is open or not. */
export const SEND_TITLE = 'Send (Enter)';

/** A phone or tablet without a keyboard: no hover, and a coarse pointer. Enter is then always a new line. */
export function onTouchDevice(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** What the cursor stands in, when Enter belongs to it: a block of code, an item of a list, or neither. */
export function cursorWithin(at: Node | null = globalThis.getSelection?.()?.anchorNode ?? null): NonNullable<ComposerFieldNow['within']> | null {
    const around = (at instanceof Element ? at : at?.parentElement ?? null)?.closest('pre, li');
    if (around == null) return null;
    return around.tagName === 'PRE' ? 'code' : 'list';
}

/**
 * What a key in a message's field does, by the one rule of every client (`composerKey` of @coolms/ui-client): Enter sends,
 * except in an item of a list or a block of code, where it is the text's own; Ctrl or Cmd with Enter always sends, Shift
 * with Enter always starts a new line, and on a touch device Enter does too. A key while an input method is composing
 * belongs to the composition (keyCode 229 on a browser that does not say so).
 */
export function composerAction(event: KeyboardEvent, within: ComposerFieldNow['within'] = null, touch = onTouchDevice()): ComposerKeyAction {
    return composerKey({
        key:         event.key,
        shift:       event.shiftKey,
        mod:         event.ctrlKey || event.metaKey,
        alt:         event.altKey,
        isComposing: event.isComposing || event.keyCode === 229,
    }, true, { within, touch });
}

/** Whether a key in a field of plain text (a thread's reply, the quick panel, an answer to a visitor) sends it. */
export function sendsMessage(event: KeyboardEvent, touch = onTouchDevice()): boolean {
    return composerAction(event, null, touch) === 'send';
}
