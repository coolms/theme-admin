import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { tap } from 'rxjs';

/** Where a hosted editor reads the text or the workbook of a file: the person's own, or one somebody shared. */
const CONTENT = /\/document\/(?:docx|xlsx)\/(?:content|shared\/[^/]+)$/;

/** The status of a file the server holds and may give, and cannot make a document of. */
const CANNOT_BE_READ = 422;

/**
 * Whether the server could read the file the page opened. The first answer about its content settles it: a file that was
 * read once stays open whatever a later read says, as the person may have written in it. A server that does not answer,
 * or answers that something else is wrong (no right, no such file, a fault of its own), says nothing about the file.
 */
@Injectable({ providedIn: 'root' })
export class UnreadableFile {
    private settled = false;
    private readonly heard = signal<{ readonly reason: string | null } | null>(null);
    /** Set once the file cannot be read, with the server's sentence for the person where it has one. */
    readonly said = this.heard.asReadonly();

    read(): void {
        this.settled = true;
    }

    refused(status: number, body: unknown): void {
        if (this.settled || status !== CANNOT_BE_READ) return;
        this.settled = true;
        const detail = (body as { detail?: unknown } | null)?.detail;
        this.heard.set({ reason: typeof detail === 'string' && detail.trim() !== '' ? detail : null });
    }
}

/** Follows the read of the file's content on its way through HttpClient; the editor that asked gets its answer as ever. */
export const followsTheRead: HttpInterceptorFn = (req, next) => {
    if (req.method !== 'GET' || !CONTENT.test(req.url.split('?')[0])) return next(req);
    const file = inject(UnreadableFile);

    return next(req).pipe(tap({
        next: (event) => {
            if (event instanceof HttpResponse) file.read();
        },
        error: (err: unknown) => {
            if (err instanceof HttpErrorResponse) file.refused(err.status, err.error);
        },
    }));
};
