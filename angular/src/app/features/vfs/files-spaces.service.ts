import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { AppConfigState } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { catchError, map, type Observable, of, shareReplay, switchMap, tap } from 'rxjs';
import type { FilesSpace } from './files-address';

/** The server's name for the right to Drive, whose list of spaces this is. */
export const DRIVE_USE = 'vfs.drive.use';

/**
 * The person's spaces (`GET /vfs/spaces`), whose keys stand first in the addresses of folders and files: asked once and
 * kept. The list is Drive's, and an editor opened from Documents reads it too: whoever has no Drive is not asked for it
 * and has none, and the addresses go from the root. The same where the server does not answer; then the next question is
 * asked anew.
 */
@Injectable({ providedIn: 'root' })
export class FilesSpaces {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private asked: Observable<readonly FilesSpace[]> | null = null;

    all(): Observable<readonly FilesSpace[]> {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return this.asked ??= this.http.get<{ results?: ReadonlyArray<{ action?: string; state?: string }> }>(
            `${base}/capabilities`, { params: { actions: DRIVE_USE } },
        ).pipe(
            switchMap(may => ((may?.results ?? []).some(r => r.action === DRIVE_USE && r.state === 'allowed')
                ? this.http.get<{ spaces?: unknown }>(`${base}/vfs/spaces`)
                : of({ spaces: [] }))),
            map(answer => (Array.isArray(answer?.spaces) ? answer.spaces : []).flatMap((s: { key?: unknown; root?: unknown }) =>
                (typeof s?.key === 'string' && s.key !== '' && typeof s.root === 'string' ? [{ key: s.key, rootPath: s.root }] : []))),
            catchError(() => of([]).pipe(tap(() => { this.asked = null; }))),
            shareReplay(1),
        );
    }
}
