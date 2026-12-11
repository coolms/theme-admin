import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { Observable } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';

/**
 * Save as template, and Save as document (Dmitry, 2026-12-11): a new file beside the source, the same Office package
 * with the other declaration (.docx and .dotx, .xlsx and .xltx, .pptx and .potx). The source is never changed.
 */
export type SaveAs = 'template' | 'document';

const TEMPLATE_OF: Readonly<Record<string, string>> = { docx: 'dotx', xlsx: 'xltx', pptx: 'potx' };
const DOCUMENT_OF: Readonly<Record<string, string>> = { dotx: 'docx', xltx: 'xlsx', potx: 'pptx' };

/** A file name's extension, lower case; '' when it has none. */
export function extensionOf(path: string | null | undefined): string {
    const name = (path ?? '').split('/').pop() ?? '';
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** What a file can be saved as: an Office document as its template, an Office template as its document, else nothing. */
export function saveAsOf(path: string | null | undefined): SaveAs | null {
    const ext = extensionOf(path);
    return ext in TEMPLATE_OF ? 'template' : ext in DOCUMENT_OF ? 'document' : null;
}

/** The name the new file takes beside the source: "Offer.docx" saved as a template is "Offer.dotx". */
export function savedName(path: string, as: SaveAs): string | null {
    const name = path.split('/').pop() ?? '';
    const ext = extensionOf(name);
    const target = as === 'template' ? TEMPLATE_OF[ext] : DOCUMENT_OF[ext];
    return target ? `${name.slice(0, name.length - ext.length)}${target}` : null;
}

/** The n-th name that keeps both: "Offer.dotx" with 2 is "Offer (2).dotx". */
export function keepBothName(name: string, n: number): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

/** A refusal's sentence: the server's `detail`, or a general one. */
export function refusalOf(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
        const detail = (err.error as { detail?: unknown } | null)?.detail;
        if (typeof detail === 'string' && detail.trim() !== '') return detail;
    }
    return 'Something went wrong. Try again.';
}

export function isNameTaken(err: unknown): boolean {
    return err instanceof HttpErrorResponse && err.status === 409;
}

@Injectable({ providedIn: 'root' })
export class DocumentSaveAsService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);

    private get apiBase(): string {
        return this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
    }

    /** Writes the other form beside the file; `name`, when given, is the new file's name in the same folder. */
    saveAs(path: string, as: SaveAs, name?: string): Observable<{ path: string; name: string }> {
        return this.http.post<{ path: string; name: string }>(`${this.apiBase}/document/files/save-as`,
            name === undefined ? { path, as } : { path, as, name });
    }
}
