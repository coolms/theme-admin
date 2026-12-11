import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';
import type { NodeDto } from '../../vfs/vfs.types';
import { inspectedFrom, type InspectedFile } from './upload-kind';

/**
 * Uploads in Documents: the server inspects the files first and stores nothing, then each file is stored as the
 * person chose. A server that has no inspection yet answers 404 or 405: that is `null`, and the page keeps its former
 * upload. Any other failure is a failure.
 */
@Injectable({ providedIn: 'root' })
export class DocumentsUploadService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);

    private get apiBase(): string {
        return this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
    }

    /** What each file is and how it may be kept, in this folder, for this person; null when the server cannot say. */
    inspect(files: readonly File[], folderPath: string): Observable<InspectedFile[] | null> {
        const form = new FormData();
        form.append('folder', folderPath);
        for (const f of files) form.append('files[]', f, f.name);
        return this.http.post<unknown>(`${this.apiBase}/document/uploads/inspect`, form).pipe(
            map(body => inspectedFrom(body)),
            catchError((e: unknown) => e instanceof HttpErrorResponse && (e.status === 404 || e.status === 405)
                ? of(null)
                : throwError(() => e)),
        );
    }

    /** Stores one file in the folder, as a template or as a document; a refusal comes back with the server's reason. */
    keep(file: File, folderPath: string, as: 'template' | 'document', keepBoth = false): Observable<NodeDto> {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('path', `${folderPath.replace(/\/+$/, '')}/${file.name}`);
        form.append('as', as);
        // A name already taken: refused (409), or kept beside it under the next free numbered name.
        if (keepBoth) form.append('keepBoth', '1');
        return this.http.post<NodeDto>(`${this.apiBase}/vfs/files/upload`, form);
    }
}
