import type { ThemeConfigResponse, VfsApiManifest } from '@coolms/core-angular';
import type { Session } from '@coolms/ui-client';
import { callApi, type FetchLike } from './page-api';

/** The Workspace manifest's address, which a Workspace sign-in may read. */
export const WORKSPACE_MANIFEST = '/api/v1/workspace/manifest';

/** What the hosted editors read to reach a file: the Workspace manifest's `editors` part, as the server answers it. */
export interface EditorsPart {
    readonly apiBase: string;
    readonly vfs: { readonly fileContentUrl: string; readonly binaryWriteUrl: string };
}

/** The `editors` part when it is whole, else null: a page never makes up an address the server did not give. */
export function editorsPartOf(manifest: unknown): EditorsPart | null {
    const editors = (manifest as { editors?: unknown } | null)?.editors as Partial<EditorsPart> | undefined;
    const vfs = editors?.vfs as Partial<EditorsPart['vfs']> | undefined;
    const isPath = (v: unknown): v is string => typeof v === 'string' && v.startsWith('/');
    if (!editors || !isPath(editors.apiBase) || !vfs || !isPath(vfs.fileContentUrl) || !isPath(vfs.binaryWriteUrl)) {
        return null;
    }
    return { apiBase: editors.apiBase, vfs: { fileContentUrl: vfs.fileContentUrl, binaryWriteUrl: vfs.binaryWriteUrl } };
}

/**
 * The app config the hosted editors read from the store, built from the `editors` part: the API base and the two file
 * addresses they use, nothing else (the admin's whole manifest is not this page's to read).
 */
export function kitConfigOf(part: EditorsPart): ThemeConfigResponse {
    const vfs = { fileContentUrl: part.vfs.fileContentUrl, binaryWriteUrl: part.vfs.binaryWriteUrl } as unknown as VfsApiManifest;
    return { manifest: { apiBase: part.apiBase, vfs } };
}

/** The `editors` part read as Workspace's person; null when the manifest cannot be read or does not carry it whole. */
export async function readEditorsPart(session: Session, fetchFn: FetchLike, origin: string): Promise<EditorsPart | null> {
    const answer = await callApi(session, fetchFn, origin, 'GET', WORKSPACE_MANIFEST);
    return answer.status === 200 ? editorsPartOf(answer.body) : null;
}
