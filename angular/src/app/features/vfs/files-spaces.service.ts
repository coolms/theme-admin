import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { AppConfigState } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { catchError, map, type Observable, of, shareReplay, tap } from 'rxjs';
import type { FilesSpace } from './files-address';

/**
 * The person's spaces (`GET /vfs/spaces`), whose keys stand first in the addresses of folders and files: asked once and
 * kept. Where the server does not answer there are none, the addresses go from the root, and the next question is asked anew.
 */
@Injectable({ providedIn: 'root' })
export class FilesSpaces {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private asked: Observable<readonly FilesSpace[]> | null = null;

    all(): Observable<readonly FilesSpace[]> {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return this.asked ??= this.http.get<{ spaces?: unknown }>(`${base}/vfs/spaces`).pipe(
            map(answer => (Array.isArray(answer?.spaces) ? answer.spaces : []).flatMap((s: { key?: unknown; root?: unknown }) =>
                (typeof s?.key === 'string' && s.key !== '' && typeof s.root === 'string' ? [{ key: s.key, rootPath: s.root }] : []))),
            catchError(() => of([]).pipe(tap(() => { this.asked = null; }))),
            shareReplay(1),
        );
    }
}
