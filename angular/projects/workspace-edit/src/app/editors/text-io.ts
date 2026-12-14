import type { Session } from '@coolms/ui-client';
import { callApi, type FetchLike } from '../session/page-api';

/** Where a text file's content is read and written. */
export function contentPath(path: string): string {
    return `/api/v1/vfs/files/content?path=${encodeURIComponent(path)}`;
}

/** A text file read: its text and the version it is at, or the server's refusal. */
export type TextRead =
    | { readonly kind: 'read'; readonly content: string; readonly version: string }
    | { readonly kind: 'refused'; readonly status: number; readonly sentence: string | null };

/** A save: the version written, or why not (412 saved meanwhile, 404 deleted meanwhile, else the server's sentence). */
export type TextSaved =
    | { readonly kind: 'saved'; readonly version: string }
    | { readonly kind: 'failed'; readonly status: number; readonly sentence: string | null };

function sentenceOf(body: unknown): string | null {
    const detail = (body as { detail?: unknown } | null)?.detail;
    return typeof detail === 'string' && detail.trim() !== '' ? detail : null;
}

/** Reads a text file as the signed-in person: its content and the version its bytes are at. */
export async function readText(session: Session, fetchFn: FetchLike, origin: string, path: string): Promise<TextRead> {
    const answer = await callApi(session, fetchFn, origin, 'GET', contentPath(path));
    if (answer.status < 200 || answer.status > 299) return { kind: 'refused', status: answer.status, sentence: sentenceOf(answer.body) };
    const body = (answer.body ?? {}) as { content?: unknown; contentHash?: unknown };
    return {
        kind: 'read',
        content: typeof body.content === 'string' ? body.content : '',
        version: typeof body.contentHash === 'string' ? body.contentHash : '',
    };
}

/**
 * Saves a text file over the version it was opened at (If-Match): another save meanwhile answers 412 and nothing is
 * overwritten; a deletion meanwhile answers 404 and nothing is made again.
 */
export async function saveText(
    session: Session,
    fetchFn: FetchLike,
    origin: string,
    path: string,
    content: string,
    version: string,
): Promise<TextSaved> {
    const answer = await callApi(session, fetchFn, origin, 'PUT', contentPath(path), { content }, { 'If-Match': `"${version}"` });
    if (answer.status < 200 || answer.status > 299) return { kind: 'failed', status: answer.status, sentence: sentenceOf(answer.body) };
    const hash = (answer.body as { contentHash?: unknown } | null)?.contentHash;
    return { kind: 'saved', version: typeof hash === 'string' ? hash : version };
}
