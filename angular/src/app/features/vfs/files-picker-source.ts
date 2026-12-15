import { HttpErrorResponse } from '@angular/common/http';
import type { Store } from '@ngxs/store';
import { Observable, catchError, map, throwError } from 'rxjs';
import { AuthState } from '@coolms/core-angular';
import {
    FilesPickerDenied,
    FilesPickerFailure,
    FilesPickerRestart,
    type FilesPickerChoice,
    type FilesPickerEntry,
    type FilesPickerPage,
    type FilesPickerSpace,
    type VfsNodeDto,
    type VfsTreeService,
} from '@coolms/ui-angular';
import { isPageLinkInvalid } from './page-link-invalid';

/**
 * The folders the Files picker shows a host that attaches files (Mail, the chat): the person's own files first, then
 * everything they may read; each folder a page at a time, folders before files; and why a listed file cannot be
 * chosen, by the host's own rule, from the listing that showed it.
 */
export class FilesPickerSource {
    /** Why a listed file cannot be chosen, by node id. */
    private readonly reasons = new Map<string, string>();

    constructor(
        private readonly vfs: VfsTreeService,
        private readonly store: Store,
        private readonly reasonFor: (node: VfsNodeDto) => string | null,
    ) {}

    /** The person's own files first, then everything they may read. */
    spaces(): FilesPickerSpace[] {
        const uid = this.store.selectSnapshot(AuthState.currentUser)?.id;
        const all: FilesPickerSpace = { id: 'all', name: 'All files' };

        return uid ? [{ id: 'home', name: 'My files' }, all] : [all];
    }

    /** One page of a folder of a space, folders first. */
    list(space: string, path: string, cursor?: string): Observable<FilesPickerPage> {
        const full = (this.rootOf(space) + (path === '' ? '' : '/' + path)) || '/';

        return this.vfs.listChildren(full, { limit: 100, cursor }).pipe(
            map((page): FilesPickerPage => {
                const entries = page.member.map((n): FilesPickerEntry => {
                    const folder = n.isContainer;
                    if (!folder) {
                        const reason = this.reasonFor(n);
                        if (reason) this.reasons.set(n.id, reason);
                        else this.reasons.delete(n.id);
                    }

                    return { id: n.id, name: n.name, label: n.title, kind: folder ? 'folder' : 'file', size: n.size, mimeType: n.mimeType };
                });
                // Folders first, each group in the server's order.
                const sorted = [...entries.filter((e) => e.kind === 'folder'), ...entries.filter((e) => e.kind === 'file')];

                return { entries: sorted, next: page.hasMore ? page.nextCursor : null };
            }),
            // A next page whose link is no longer valid: the picker reads the folder again from its first page, once.
            catchError((e: unknown) => throwError(() => (isPageLinkInvalid(e) ? new FilesPickerRestart()
                : e instanceof HttpErrorResponse && (e.status === 403 || e.status === 404) ? new FilesPickerDenied()
                : new FilesPickerFailure('The folder could not be read.')))),
        );
    }

    /** Why a listed file cannot be chosen, or nothing. */
    disabledReason(entry: FilesPickerEntry): string | null {
        return this.reasons.get(entry.id) ?? null;
    }

    /** A chosen file's path, as Files shows it. */
    pathOf(choice: FilesPickerChoice): string {
        return this.rootOf(choice.space) + (choice.path === '' ? '' : '/' + choice.path) + '/' + choice.name;
    }

    private rootOf(space: string): string {
        const uid = this.store.selectSnapshot(AuthState.currentUser)?.id;

        return space === 'home' && uid ? '/home/' + uid : '';
    }
}
