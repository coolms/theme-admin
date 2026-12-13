import { HttpErrorResponse } from '@angular/common/http';

/**
 * A file chosen from Files to go with a message. The client names it by its path and nothing more; at send the server
 * checks the sender may read it, copies it into the message as an upload, and judges its size and type itself.
 */
export interface ChosenFile {
    readonly path: string;
    /** The name shown in the input. */
    readonly name: string;
    readonly sizeBytes: number | null;
    readonly mimeType: string | null;
}

/** The most files from Files one message names. */
export const CHAT_FILES_MAX = 10;

/** The largest file a chat message carries (an upload's limit, which the server applies to a copy too). */
export const CHAT_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** The problem type of a send refused for its files: nothing was sent. */
export const FILES_REFUSED_TYPE = '/errors/chat/files-refused';

/** Why the server refused one of a message's files. */
export type FileRefusal = 'unreadable' | 'too-large' | 'type';

/** One refused file: its place among the files sent, and why. */
export interface RefusedFile {
    readonly index: number;
    readonly reason: FileRefusal;
}

/** The files a refused send names, or null when the error is no refusal of its files. */
export function refusedFilesOf(error: unknown): readonly RefusedFile[] | null {
    if (!(error instanceof HttpErrorResponse) || error.status !== 422) {
        return null;
    }
    const body = error.error as { type?: unknown; refused?: unknown } | null;
    if (body?.type !== FILES_REFUSED_TYPE || !Array.isArray(body.refused)) {
        return null;
    }

    return body.refused.flatMap((r: unknown): RefusedFile[] => {
        const row = r as { index?: unknown; reason?: unknown } | null;
        const reason = row?.reason;
        return typeof row?.index === 'number' && (reason === 'unreadable' || reason === 'too-large' || reason === 'type')
            ? [{ index: row.index, reason }]
            : [];
    });
}

/** What a person reads about one refused file. */
function refusalLine(name: string, reason: FileRefusal): string {
    switch (reason) {
        case 'unreadable': return `${name} cannot be read, or is no longer in Files.`;
        case 'too-large': return `${name} is larger than 25 MB.`;
        case 'type': return `${name} is a kind of file chat does not carry.`;
    }
}

/** The words beside a send refused for its files: that nothing was sent, then why, file by file. */
export function filesRefusedWords(files: readonly ChosenFile[], refused: readonly RefusedFile[]): string {
    const lines = refused.map((r) => refusalLine(files[r.index]?.name ?? 'A file', r.reason));

    return ['Not sent.', ...lines].join(' ');
}

/** The files a refused send keeps when it goes back into the input: those the server did not refuse. */
export function filesNotRefused(files: readonly ChosenFile[], refused: readonly RefusedFile[]): ChosenFile[] {
    const out = new Set(refused.map((r) => r.index));

    return files.filter((_, i) => !out.has(i));
}
