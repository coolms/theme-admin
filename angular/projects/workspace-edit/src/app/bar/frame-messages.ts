import { acceptsHostMessage, type EditorFrameMessage, type EditorMode } from '@coolms/ui-client';

/** The window the page may be framed in, as far as the page talks to it. */
export interface FrameWindow {
    readonly parent: { postMessage(message: unknown, targetOrigin: string): void } | null;
    readonly location: { readonly origin: string };
}

/**
 * Tells the frame's host (Workspace's overlay or content area) what happened: ready once the bar with its close is
 * drawn, then each save and the close. Sent only when the page is framed, and only to its own origin, so no other
 * site learns of it; standalone (an address opened directly) it sends nothing.
 */
export function tellFrame(win: FrameWindow, message: EditorFrameMessage): boolean {
    const parent = win.parent;
    if (parent === null || parent === (win as unknown)) return false;
    parent.postMessage(message, win.location.origin);
    return true;
}

/** The window whose address says the mode: the page's own. */
export interface AddressedWindow extends FrameWindow {
    readonly location: { readonly origin: string; readonly pathname: string; readonly search: string };
    readonly history: { readonly state: unknown; replaceState(state: unknown, unused: string, url: string): void };
}

/**
 * Says the mode the file is open in, once for each change: the page's own address ends in it (`#edit` or `#view`, the
 * entry of the history replaced, so a reload opens the same and Back leads past it), and the frame's host is told.
 */
export function modeTeller(win: AddressedWindow): (mode: EditorMode) => void {
    let said: EditorMode | null = null;
    return (mode) => {
        if (mode === said) return;
        said = mode;
        // The whole address: a fragment alone would resolve against the document's base and lose the file.
        win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}#${mode}`);
        tellFrame(win, { type: 'coolms.editor.mode', mode });
    };
}

/** Whether a message is the framing window's ask to leave; a page that is not framed is asked by nobody. */
export function asksToLeave(event: { readonly origin: string; readonly source: unknown; readonly data: unknown }, win: FrameWindow): boolean {
    const host = win.parent === (win as unknown) ? null : win.parent;
    return acceptsHostMessage(event, win.location.origin, host) !== null;
}
