import type { Answer } from '@coolms/ui-client';
import type { HostedFileAddress } from '@coolms/ui-angular';
import { factsOf, type FactsReading, type PageEditors } from './file-facts';

/**
 * Said when a shared file is not there for the person any more. The server answers the same for a share that ended and
 * for a file its owner deleted, so the sentence does not tell them apart either.
 */
export const NOT_AVAILABLE = 'This file is not available to you any more. Copy the text you want to keep.';

/** The name of a shared file that could not be read: its address holds an id, which says nothing to a person. */
export const SHARED_FILE_NAME = 'Shared file';

/** The kinds that are read and saved by the id of a shared file, by their MIME types. Every other kind goes by a path. */
const FORMATS: Readonly<Record<string, 'docx' | 'xlsx'>> = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.template': 'xlsx',
};

/** Where the server says what a shared file is; `path` is `/<id>`, as the page's address names it. */
export function sharedFactsPath(path: string): string {
    return `/api/v1/vfs/files${path}/place`;
}

/** Where the editor of a shared file reads and saves it; null for a kind that has no such address. */
export function sharedAddress(path: string, mimeType: string): HostedFileAddress | null {
    const format = Object.hasOwn(FORMATS, mimeType) ? FORMATS[mimeType] : undefined;
    if (format === undefined) return null;
    const at = `/api/v1/document/${format}/shared${path}`;
    return { open: at, save: at, withChanges: at };
}

/**
 * What the editor shell needs to open a shared file, from the server's answer for its place. The file stays `/<id>`
 * here, whatever path the answer names. Whether the answer lets the person write is not asked: it may speak of the folder
 * and not of the share, and a share lets a person change this one file who may save no such file of their own. The file
 * opens to edit, and the read of its content, which asks the share, says whether it may be.
 */
export function sharedFactsOf(path: string, answer: Answer, editors: PageEditors): FactsReading {
    const place = (answer.body ?? {}) as { readonly entry?: Readonly<Record<string, unknown>> | null };
    const entry = place.entry ?? {};
    const rights = (entry['permissions'] ?? {}) as { readonly read?: unknown };
    const refused = answer.status < 200 || answer.status > 299;
    return factsOf(path, refused ? answer : {
        ...answer,
        body: {
            ...entry,
            path,
            name: typeof entry['name'] === 'string' && entry['name'] !== '' ? entry['name'] : SHARED_FILE_NAME,
            permissions: { read: rights.read, write: true },
        },
    }, {
        editorFor: (mimeType) => (sharedAddress(path, mimeType) === null ? null : editors.editorFor(mimeType)),
        viewerFor: () => null,
    });
}
