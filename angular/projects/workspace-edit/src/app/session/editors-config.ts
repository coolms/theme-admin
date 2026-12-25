import type { IdentityApiManifest, ThemeConfigResponse, VfsApiManifest } from '@coolms/core-angular';
import type { EditorProfileManifest } from '@coolms/editor-angular';
import type { Session } from '@coolms/ui-client';
import { callApi, type FetchLike } from './page-api';

/** The Workspace manifest's address, which a Workspace sign-in may read. */
export const WORKSPACE_MANIFEST = '/api/v1/workspace/manifest';

/** What the hosted editors read to reach a file: the Workspace manifest's `editors` part, as the server answers it. */
export interface EditorsPart {
    readonly apiBase: string;
    readonly vfs: { readonly fileContentUrl: string; readonly binaryWriteUrl: string };
    /** Where the person's own settings are read: the date format and the clock a workbook's dates follow. Absent, the platform's are used. */
    readonly identity?: { readonly settingsUrl: string };
    /** The document editor's profiles by name, from the same manifest's `editor`, as the admin's gives them; absent, no document is edited here. */
    readonly profiles?: Readonly<Record<string, EditorProfileManifest>>;
}

/** The `editors` part when it is whole, else null: a page never makes up an address the server did not give. */
export function editorsPartOf(manifest: unknown): EditorsPart | null {
    const editors = (manifest as { editors?: unknown } | null)?.editors as Partial<EditorsPart> | undefined;
    const vfs = editors?.vfs as Partial<EditorsPart['vfs']> | undefined;
    // A path of this origin: one slash. After two, or a slash and a backslash, a browser reads the name of a host, and
    // it drops a tab and a line break wherever they stand, so an address with one of them is not taken.
    const isPath = (v: unknown): v is string => typeof v === 'string' && /^\/(?![/\\])[^\t\n\r]*$/.test(v);
    if (!editors || !isPath(editors.apiBase) || !vfs || !isPath(vfs.fileContentUrl) || !isPath(vfs.binaryWriteUrl)) {
        return null;
    }
    const profiles = Object.entries((manifest as { editor?: { profiles?: EditorsPart['profiles'] } }).editor?.profiles ?? {}).filter(([, p]) => Array.isArray(p?.contributors) && Array.isArray(p.allowedWidgets));
    return {
        apiBase: editors.apiBase,
        vfs: { fileContentUrl: vfs.fileContentUrl, binaryWriteUrl: vfs.binaryWriteUrl },
        ...(isPath(editors.identity?.settingsUrl) ? { identity: { settingsUrl: editors.identity.settingsUrl } } : {}),
        ...(profiles.length === 0 ? {} : { profiles: Object.fromEntries(profiles) }),
    };
}

/**
 * The app config the hosted editors read from the store, built from the `editors` part: the API base and the two file
 * addresses they use, the address of the person's settings, and the document editor's profiles, nothing else (the
 * admin's whole manifest is not this page's to read).
 */
export function kitConfigOf(part: EditorsPart): ThemeConfigResponse {
    const vfs = { fileContentUrl: part.vfs.fileContentUrl, binaryWriteUrl: part.vfs.binaryWriteUrl } as unknown as VfsApiManifest;
    const identity = part.identity ? { identity: { settingsUrl: part.identity.settingsUrl } as unknown as IdentityApiManifest } : {};
    return { manifest: { apiBase: part.apiBase, vfs, ...identity, ...(part.profiles ? { editor: { profiles: part.profiles } as NonNullable<ThemeConfigResponse['manifest']>['editor'] } : {}) } };
}

/** The `editors` part read as Workspace's person; null when the manifest cannot be read or does not carry it whole. */
export async function readEditorsPart(session: Session, fetchFn: FetchLike, origin: string): Promise<EditorsPart | null> {
    const answer = await callApi(session, fetchFn, origin, 'GET', WORKSPACE_MANIFEST);
    return answer.status === 200 ? editorsPartOf(answer.body) : null;
}
