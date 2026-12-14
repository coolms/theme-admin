import type { EditorFrameMessage } from '@coolms/ui-client';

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
