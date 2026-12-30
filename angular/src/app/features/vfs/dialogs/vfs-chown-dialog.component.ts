import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngxs/store';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { AppConfigState, ErrorHandlerService, isElevationRefusal } from '@coolms/core-angular';
import { ElevationRequiredComponent, ModalComponent, UserSearchSelectComponent } from '@coolms/ui-angular';
import { catchError, map, of, startWith, switchMap, tap } from 'rxjs';

export interface ChownPayload {
    path:           string;
    uid:            string;
    gid:            string;
    recursive:      boolean;
    applyToFiles:   boolean;
    applyToFolders: boolean;
}

/** Data passed in by the opener via CDK `Dialog.open(..., { data })`. */
export interface ChownDialogData {
    nodeName:    string;
    initialUid:  string;
    initialGid:  string;
    isDirectory: boolean;
}

/**
 * A3 dialog convergence: VFS "Ownership" dialog now renders the platform
 * `<app-modal>` chrome instead of a bespoke native `<dialog>`. Opened via
 * CDK `Dialog.open()` (data in via DIALOG_DATA, result out via DialogRef --
 * the `ChownPayload` or null; the opener fills `path`).
 *
 * The names of people and groups are read in an elevated session only, also by the owner of the file, who may change
 * it without one: refused for want of it, the Elevate state stands in place of the two lists; refused otherwise, the
 * server's sentence does. Never two empty lists.
 */
@Component({
    selector: 'app-vfs-chown-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ElevationRequiredComponent, UserSearchSelectComponent, ModalComponent],
    template: `
        <app-modal [title]="'Ownership: ' + data.nodeName">
            @if (names() === 'elevation') {
                <cms-elevation-required data-test="ownership-elevation-required"
                    hint="The names of people and groups are read in an elevated session. Your password is asked once."
                    (elevated)="readAgain()" />
            } @else if (names() === 'refused') {
                <div class="names-refused" data-test="ownership-refused">The names of people and groups could not be read. {{ refusal() }}</div>
            } @else if (names() === 'reading') {
                <div class="names-reading" data-test="ownership-reading">Loading…</div>
            } @else {

            <div class="field-group">
                <label class="field-label">Owner (user)</label>
                <app-user-search-select
                    [apiUrl]="usersApiUrl()"
                    [value]="selectedUid"
                    entityLabel="user"
                    placeholder="Select owner"
                    (valueChange)="selectedUid = $event" />
            </div>

            <div class="field-group">
                <label class="field-label">Group</label>
                <app-user-search-select
                    [apiUrl]="groupsApiUrl()"
                    [value]="selectedGid()"
                    entityLabel="group"
                    placeholder="Select group"
                    (valueChange)="selectedGid.set($event)" />
                @if (groupWords(); as words) { <div class="group-words">{{ words }}</div> }
            </div>

            @if (data.isDirectory) {
                <hr class="dlg-sep">
                <label class="chk-row" (click)="recursive = !recursive">
                    <span class="cms-checkbox" [class.cms-checkbox--checked]="recursive">
                        <i class="bi bi-check"></i>
                    </span>
                    Apply recursively to all contents
                </label>

                @if (recursive) {
                    <div class="recursive-opts">
                        <label class="chk-row" (click)="applyToFiles = !applyToFiles">
                            <span class="cms-checkbox" [class.cms-checkbox--checked]="applyToFiles">
                                <i class="bi bi-check"></i>
                            </span>
                            Apply to files
                        </label>
                        <label class="chk-row" (click)="applyToFolders = !applyToFolders">
                            <span class="cms-checkbox" [class.cms-checkbox--checked]="applyToFolders">
                                <i class="bi bi-check"></i>
                            </span>
                            Apply to sub-folders
                        </label>
                    </div>
                }
            }

            }

            <!-- ng-container, not a div: see vfs-chmod-dialog -- a wrapper makes
                 both buttons one flex child and defeats the footer's gap. -->
            <ng-container footer>
                <button type="button" class="cms-btn" (click)="cancel()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary"
                        [disabled]="names() !== 'ready' || !selectedUid || !selectedGid()"
                        (click)="confirm()">
                    Apply
                </button>
            </ng-container>
        </app-modal>
    `,
    styles: [`
        .field-group    { margin-bottom: 14px; }
        .field-label    { display: block; font-size: .8rem; font-weight: 600; color: var(--cms-text, #111827); margin-bottom: 5px; }
        .group-words    { font-size: .8rem; color: var(--cms-text-secondary, #525a66); margin-top: 5px; max-width: 420px; }
        .names-refused, .names-reading { font-size: .875rem; color: var(--cms-text-secondary, #525a66); max-width: 420px; }
        .dlg-sep        { margin: 12px 0; border: none; border-top: 1px solid var(--cms-border, #e5e7eb); }
        .chk-row        { display: flex; align-items: center; gap: 8px; font-size: .875rem; color: var(--cms-text, #111827); cursor: pointer; user-select: none; margin-bottom: 6px; }
        .recursive-opts { padding-left: 24px; display: flex; flex-direction: column; }
    `],
})
export class VfsChownDialogComponent {
    private readonly dialogRef = inject<DialogRef<ChownPayload | null>>(DialogRef);
    readonly data  = inject<ChownDialogData>(DIALOG_DATA);
    private readonly store = inject(Store);
    private readonly http  = inject(HttpClient);
    private readonly errors = inject(ErrorHandlerService);

    usersApiUrl = computed(() => {
        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        return manifest?.auth?.usersApi ?? '';
    });

    groupsApiUrl = computed(() => {
        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        return manifest?.auth?.groupsApi ?? '';
    });

    selectedUid    = this.data.initialUid;
    readonly selectedGid = signal(this.data.initialGid);
    /** Whether this person reads the names now: the answer for the file's own group, asked on opening, decides. */
    readonly names = signal<'reading' | 'ready' | 'elevation' | 'refused'>('reading');
    readonly refusal = signal('');
    private readonly turn = signal(0);
    private readonly asked = computed(() => ({ gid: this.selectedGid(), turn: this.turn() }));
    /** Whom the picked group includes, in the server's words; nothing while they are read or cannot be. */
    readonly groupWords = toSignal(toObservable(this.asked).pipe(
        switchMap(({ gid }) => {
            const url = this.groupsApiUrl();
            if (!gid || !url) {
                this.names.set('ready');
                return of('');
            }
            return this.http.get<{ description?: string | null }>(`${url}/${encodeURIComponent(gid)}`).pipe(
                tap(() => this.names.set('ready')),
                map(group => group.description ?? ''),
                catchError((err: unknown) => {
                    this.notRead(err);
                    return of('');
                }),
                startWith(''),
            );
        }),
    ), { initialValue: '' });
    recursive      = false;
    applyToFiles   = true;
    applyToFolders = true;

    /** The session is elevated now: the names are asked for again. */
    protected readAgain(): void {
        this.names.set('reading');
        this.turn.update(n => n + 1);
    }

    /** A refusal closes the lists; any other failure, a group that is gone included, leaves them to be chosen from. */
    private notRead(err: unknown): void {
        if (isElevationRefusal(err)) {
            this.names.set('elevation');
        } else if (err instanceof HttpErrorResponse && err.status === 403) {
            this.refusal.set(this.errors.humanize(err));
            this.names.set('refused');
        } else {
            this.names.set('ready');
        }
    }

    confirm(): void {
        this.dialogRef.close({
            path:           '',          // filled by caller
            uid:            this.selectedUid,
            gid:            this.selectedGid(),
            recursive:      this.recursive,
            applyToFiles:   this.applyToFiles,
            applyToFolders: this.applyToFolders,
        });
    }

    cancel(): void {
        this.dialogRef.close(null);
    }
}
