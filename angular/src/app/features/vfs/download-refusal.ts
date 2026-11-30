import { HttpErrorResponse } from '@angular/common/http';

/** The download refusal for a link whose time has passed (a correctly signed one). */
export const DOWNLOAD_EXPIRED = 'This download link has expired. Open the file again to get a new one.';
/** The download refusal for everything else: no access, a bad signature, a moved or missing file, no answer. */
export const DOWNLOAD_DENIED = "You don't have access to this file.";

/**
 * What a refused download says: the server names the case by its problem type (410 `/errors/vfs/signed-url-expired`
 * for an expired link); any other refusal, or no answer at all, says the person has no access.
 */
export function downloadRefusal(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
        const type = (err.error as { type?: unknown } | null)?.type;
        if (typeof type === 'string' ? type.endsWith('/errors/vfs/signed-url-expired') : err.status === 410) {
            return DOWNLOAD_EXPIRED;
        }
    }

    return DOWNLOAD_DENIED;
}
