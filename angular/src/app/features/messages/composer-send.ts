import { chatKey, type ChatKeyAction } from '@coolms/editor-client/chat-input';

/** What Send says under the pointer: the key that sends, which depends on whether the formatting bar is open. */
export function sendTitle(barOpen: boolean): string {
    return barOpen ? 'Send (Ctrl+Enter)' : 'Send (Enter)';
}

/** Send's title in a field without a formatting bar (a thread's reply, the quick panel). */
export const SEND_TITLE = sendTitle(false);

/** A phone or tablet without a keyboard: no hover, and a coarse pointer. Enter is then always a new line. */
export function onTouchDevice(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/**
 * What a key in a message's field does, by the chat input's rule of @coolms/editor-client: with the bar closed, Enter
 * sends and Shift+Enter makes a new line; with the bar open, Enter makes a new line and Ctrl or Cmd with Enter sends; on
 * a touch device Enter is always a new line. A key while an input method is composing belongs to the composition
 * (keyCode 229 on a browser that does not say so).
 */
export function composerAction(event: KeyboardEvent, barOpen = false, touch = onTouchDevice()): ChatKeyAction {
    return chatKey(event.key, {
        shift:     event.shiftKey,
        ctrl:      event.ctrlKey,
        meta:      event.metaKey,
        alt:       event.altKey,
        composing: event.isComposing || event.keyCode === 229,
    }, { barOpen, touch });
}

/** Whether a key in a message's field sends it. */
export function sendsMessage(event: KeyboardEvent, barOpen = false, touch = onTouchDevice()): boolean {
    return composerAction(event, barOpen, touch) === 'send';
}
