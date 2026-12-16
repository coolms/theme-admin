import type { Answer, EditorFacts } from '@coolms/ui-client';

/** The editors and viewers this page has, by the MIME types they open. Empty until an editor is added. */
export interface PageEditors {
    /** The editor that edits files of this MIME type here, or null. */
    editorFor(mimeType: string): string | null;
    /** The viewer that shows files of this MIME type here, or null. */
    viewerFor(mimeType: string): string | null;
}

/** The facts read, or the server's refusal of the read (its sentence, when it gave one). */
export type FactsReading =
    | { readonly kind: 'facts'; readonly facts: EditorFacts; readonly mimeType: string; readonly node?: unknown }
    | { readonly kind: 'refused'; readonly status: number; readonly sentence: string | null };

/** The node answer's fields the page reads. */
interface NodeAnswer {
    readonly name?: unknown;
    readonly path?: unknown;
    readonly mimeType?: unknown;
    readonly contentHash?: unknown;
    readonly permissions?: { readonly read?: unknown; readonly write?: unknown } | null;
}

/** The path of the node read, as the page asks for it. */
export function factsPath(path: string): string {
    return `/api/v1/vfs/files?path=${encodeURIComponent(path)}`;
}

/**
 * What the editor shell needs to open a file, from the server's answer for its node (`GET /api/v1/vfs/files?path=`):
 * its name, the caller's read and write rights as the server answered them, the version its bytes are at (sent back
 * with every save), and what opens it here, by its MIME type among the page's own editors. A refusal keeps the
 * server's sentence.
 */
export function factsOf(path: string, answer: Answer, editors: PageEditors): FactsReading {
    if (answer.status < 200 || answer.status > 299) {
        const detail = (answer.body as { detail?: unknown } | null)?.detail;
        return { kind: 'refused', status: answer.status, sentence: typeof detail === 'string' && detail.trim() !== '' ? detail : null };
    }
    const node = (answer.body ?? {}) as NodeAnswer;
    const mimeType = typeof node.mimeType === 'string' ? node.mimeType : '';
    const name = typeof node.name === 'string' && node.name !== '' ? node.name : (path.split('/').pop() ?? path);
    return {
        kind: 'facts',
        mimeType,
        // The answer as given, for a kit editor drawn with the node it was read from.
        node: answer.body,
        facts: {
            path: typeof node.path === 'string' && node.path !== '' ? node.path : path,
            name,
            rights: { read: node.permissions?.read === true, write: node.permissions?.write === true },
            opensWith: { editor: editors.editorFor(mimeType), viewer: editors.viewerFor(mimeType) },
            version: typeof node.contentHash === 'string' ? node.contentHash : '',
        },
    };
}

/** No editor or viewer yet: every kind opens with nothing, and the shell says so. */
export const NO_PAGE_EDITORS: PageEditors = { editorFor: () => null, viewerFor: () => null };
