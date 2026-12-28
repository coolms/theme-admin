import { CANNOT_OPEN, openEditor, parseEditorAddress, SessionEndedError, switchMode, type EditorAddress, type EditorShellState, type Session } from '@coolms/ui-client';
import { callApi, type FetchLike } from '../session/page-api';
import { factsOf, factsPath, type PageEditors } from './file-facts';
import { SHARED_FILE_NAME, sharedFactsOf, sharedFactsPath } from './shared-file';

/** The sentence a page shows when Workspace's sign-in is not there (never signed in, signed out, or ended). */
export const SIGNED_OUT = 'You are signed out.';

/** What the page shows once it has read its address, the sign-in and the file. */
export type PageOpening =
    | { readonly kind: 'refused-address'; readonly sentence: string }
    | { readonly kind: 'signed-out'; readonly sentence: string }
    | { readonly kind: 'opened'; readonly address: EditorAddress; readonly state: EditorShellState; readonly mimeType: string; readonly node?: unknown; /** The status the read was refused with. */ readonly refusedWith?: number };

/** What opening a page needs. */
export interface OpenDeps {
    readonly href: string;
    readonly origin: string;
    /** Where Close may return: under this path (Workspace's /workspace/). */
    readonly base: string;
    /** The page's own path (/workspace/edit/): Close never returns here. */
    readonly editorPath: string;
    readonly fetch: FetchLike;
    readonly session: Session;
    readonly editors: PageEditors;
}

/**
 * Opens the page: its address read as the editor shell reads it, Workspace's sign-in restored from the shared store,
 * the file's facts read as the signed-in person, and the editor shell opened on them, in the mode the address's fragment
 * names; one that names none opens to edit, as far as the file's rights go. A read the server refuses opens the shell
 * refused with the server's sentence, so the bar and its Close still draw.
 */
export async function openPage(deps: OpenDeps): Promise<PageOpening> {
    const reading = parseEditorAddress(deps.href, deps.origin, deps.base, deps.editorPath);
    if (reading.kind === 'refused') return { kind: 'refused-address', sentence: reading.reason };
    const state = await deps.session.start();
    if (state.status !== 'signed-in') return { kind: 'signed-out', sentence: SIGNED_OUT };
    const path = reading.address.path;
    // A file somebody shared is known by its id: it has no path among the person's own files.
    const shared = reading.address.space !== undefined;
    let answer;
    try {
        answer = await callApi(deps.session, deps.fetch, deps.origin, 'GET', shared ? sharedFactsPath(path) : factsPath(path));
    } catch (error) {
        if (error instanceof SessionEndedError) return { kind: 'signed-out', sentence: SIGNED_OUT };
        throw error;
    }
    const facts = (shared ? sharedFactsOf : factsOf)(path, answer, deps.editors);
    if (facts.kind === 'refused') {
        const name = shared ? SHARED_FILE_NAME : (path.split('/').pop() ?? path);
        const refused = openEditor({
            path, name, rights: { read: false, write: false }, opensWith: { editor: null, viewer: null }, version: '',
            refusal: facts.sentence ?? CANNOT_OPEN,
        });
        return { kind: 'opened', address: reading.address, state: refused, mimeType: '', refusedWith: facts.status };
    }
    const opened = openEditor(facts.facts);
    const shell = reading.address.mode === 'view' ? switchMode(opened, 'view')[0] : opened;
    return { kind: 'opened', address: reading.address, state: shell, mimeType: facts.mimeType, node: facts.node };
}
