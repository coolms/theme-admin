import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { CreatableKind, CreateFileRequest } from '@coolms/ui-client';

/** The server's answer to what may be created in a folder. */
export interface CreatableKindsAnswer {
    readonly folder: string;
    readonly kinds: ReadonlyArray<CreatableKind>;
}

/** The file the server created. */
export interface CreatedFile {
    readonly id: string;
    readonly path: string;
    readonly name: string;
    readonly kind: string;
    readonly format: string;
}

/** A refusal of a create: the server's sentence, and the dialog field it is about when it names one. */
export interface CreateRefusal {
    readonly sentence: string;
    readonly field: string | null;
}

const KINDS = '/api/v1/vfs/creatable-kinds';
const CREATE = '/api/v1/vfs/files/create';

/**
 * The two server routes of creating a file of a kind: what this person may create in a folder (`documents` asks only
 * for document kinds), and the create itself. The server adds the extension and checks every option again.
 */
@Injectable({ providedIn: 'root' })
export class CreateFileApiService {
    private readonly http = inject(HttpClient);

    kinds(folder: string, documentsOnly: boolean): Observable<CreatableKindsAnswer> {
        let params = new HttpParams().set('folder', folder);
        if (documentsOnly) params = params.set('for', 'documents');
        return this.http.get<CreatableKindsAnswer>(KINDS, { params });
    }

    create(request: CreateFileRequest): Observable<CreatedFile> {
        return this.http.post<CreatedFile>(CREATE, request);
    }

    /** A failed create as the dialog shows it: the server's own sentence and its field, else a general one. */
    static refusalOf(err: unknown): CreateRefusal {
        if (err instanceof HttpErrorResponse) {
            const body = err.error as { detail?: unknown; field?: unknown } | null;
            const detail = typeof body?.detail === 'string' && body.detail.trim() !== '' ? body.detail : null;
            const field = typeof body?.field === 'string' && body.field !== '' ? body.field : null;
            if (detail !== null) return { sentence: detail, field };
            if (err.status === 0) return { sentence: 'The server could not be reached. Try again.', field: null };
        }
        return { sentence: 'The file was not created. Try again.', field: null };
    }
}
