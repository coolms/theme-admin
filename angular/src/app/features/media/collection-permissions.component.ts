import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    OnInit,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule, NgClass } from '@angular/common';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { catchError, of } from 'rxjs';
import { failureWords } from '../../shared/failure-words';
import { modeString } from '../vfs/mode-string';
import {
    Access, everyoneChanges, COLLECTION_PRESETS, collectionMode, collectionPreset, Rights, rightsOf, RightsPreset, thumbnailsMode,
    withGroup, withOthers,
} from './media-rights';
import { MediaService } from './media.service';

@Component({
    selector: 'app-collection-permissions',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, NgClass],
    template: `
        <div class="cms-dialog" style="min-width: 440px; max-width: 500px">

            <!-- Header -->
            <div class="cms-dialog-header">
                <i class="bi" [ngClass]="'bi-' + (data.icon ?? 'key')" style="color: var(--cms-accent)"></i>
                <span style="flex:1">Permissions: <code style="font-size:.85em">{{ path() }}</code></span>
                <button type="button" class="cms-dialog-close" (click)="dialogRef.close()" title="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>

            <div class="cms-dialog-body" style="display: flex; flex-direction: column; gap: 20px">

                @if (state() === 'unread') {
                    <div class="perm-unread" role="alert">
                        The current rights could not be read, so they cannot be changed here.
                    </div>
                }

                @if (everyoneChanges(mode()) && !chosen()) {
                    <div class="perm-unread" role="status">
                        Everyone can change this collection now. Any choice here takes that away.
                    </div>
                }

                <!-- Quick presets -->
                <div>
                    <div class="perm-section-label">Quick presets</div>
                    <div class="perm-presets">
                        @for (preset of presets; track preset.key) {
                            <button type="button"
                                    class="cms-btn cms-btn-sm"
                                    [class.cms-btn-active]="activePreset() === preset.key"
                                    [disabled]="state() !== 'known'"
                                    (click)="choose(preset)">
                                {{ preset.label }}
                            </button>
                        }
                    </div>
                </div>

                @if (state() === 'known') {
                <!-- Access control rows -->
                <div>
                    <div class="perm-section-label">Access control</div>
                    <div class="perm-acl">

                        <!-- Owner -->
                        <div class="perm-row">
                            <div class="perm-who">
                                <div class="perm-avatar perm-avatar--key">
                                    <i class="bi bi-key-fill"></i>
                                </div>
                                <div>
                                    <div class="perm-name">{{ owner() }}</div>
                                    <div class="perm-sub">Owner · Full control</div>
                                </div>
                            </div>
                            <span class="perm-mode-chip">rwx</span>
                        </div>

                        <!-- Group -->
                        <div class="perm-row">
                            <div class="perm-who">
                                <div class="perm-avatar perm-avatar--group">
                                    <i class="bi bi-people-fill"></i>
                                </div>
                                <div>
                                    <div class="perm-name">Group</div>
                                    @if (groupWords(); as words) { <div class="perm-sub">{{ words }}</div> }
                                </div>
                            </div>
                            <div class="cms-select-wrap" style="width: auto">
                                <select class="cms-select-native" aria-label="Group"
                                        [value]="rights().group"
                                        (change)="setGroup($any($event.target).value)">
                                    <option value="rw">Can edit</option>
                                    <option value="r">Can view</option>
                                    <option value="">No access</option>
                                </select>
                                <span class="cms-select-arrow"><i class="bi bi-chevron-down"></i></span>
                            </div>
                        </div>

                        <!-- Others -->
                        <div class="perm-row">
                            <div class="perm-who">
                                <div class="perm-avatar perm-avatar--globe">
                                    <i class="bi bi-globe"></i>
                                </div>
                                <div class="perm-name">Everyone else</div>
                            </div>
                            <div class="cms-select-wrap" style="width: auto">
                                <select class="cms-select-native" aria-label="Everyone else"
                                        [value]="rights().others"
                                        (change)="setOthers($any($event.target).value)">
                                    <option value="r">Can view</option>
                                    <option value="">No access</option>
                                </select>
                                <span class="cms-select-arrow"><i class="bi bi-chevron-down"></i></span>
                            </div>
                        </div>
                    </div>

                    <!-- Mode preview -->
                    <div class="perm-mode-preview">
                        <span class="perm-mode-label">Mode:</span>
                        <span class="perm-mode-chip">{{ modeString(shownMode()) }}</span>
                        <span class="perm-mode-octal">({{ '0' + shownMode().toString(8) }})</span>
                    </div>
                </div>

                <!-- Apply to -->
                <div>
                    <div class="perm-section-label">Apply to</div>
                    <div class="perm-hint">What is inside may have rights of its own now. What is ticked gets the ones chosen above.</div>
                    <div class="perm-variants">
                        <label class="perm-variant-row">
                            <span class="cms-checkbox cms-checkbox--checked">
                                <i class="bi bi-check"></i>
                            </span>
                            <span class="perm-variant-name">This collection directory</span>
                        </label>
                        <label class="perm-variant-row"
                               (click)="applyToFiles.set(!applyToFiles())">
                            <span class="cms-checkbox"
                                  [class.cms-checkbox--checked]="applyToFiles()">
                                @if (applyToFiles()) { <i class="bi bi-check"></i> }
                            </span>
                            <span class="perm-variant-name">All files inside</span>
                        </label>
                        <label class="perm-variant-row"
                               (click)="applyToCache.set(!applyToCache())">
                            <span class="cms-checkbox"
                                  [class.cms-checkbox--checked]="applyToCache()">
                                @if (applyToCache()) { <i class="bi bi-check"></i> }
                            </span>
                            <span class="perm-variant-name">
                                Thumbnails
                                @if (chosen() && applyToCache()) {
                                    <span class="perm-mode-chip">{{ modeString(cacheMode()) }}</span>
                                }
                            </span>
                        </label>
                        <label class="perm-variant-row"
                               (click)="applyRecursive.set(!applyRecursive())">
                            <span class="cms-checkbox"
                                  [class.cms-checkbox--checked]="applyRecursive()">
                                @if (applyRecursive()) { <i class="bi bi-check"></i> }
                            </span>
                            <span class="perm-variant-name">Subcollections (recursive)</span>
                        </label>
                    </div>
                </div>
                }

            </div>

            <!-- Footer -->
            @if (refused(); as words) {
                <div class="perm-unread perm-refused" role="alert">{{ words }}</div>
            }
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn"
                        (click)="dialogRef.close()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary"
                        [disabled]="applying() || !canManage() || !chosen()"
                        (click)="apply()">
                    <i class="bi bi-check-lg"></i>
                    {{ applying() ? 'Applying…' : 'Apply' }}
                </button>
            </div>
        </div>
    `,
    styles: [`
        .perm-section-label {
            font-size: .6875rem; font-weight: 700; letter-spacing: .08em;
            text-transform: uppercase; color: var(--cms-text-muted);
            margin-bottom: 8px;
        }
        .perm-unread { font-size: .8125rem; color: var(--cms-danger-text); }
        .perm-refused { padding: 0 20px 12px; }
        .perm-hint { font-size: .75rem; color: var(--cms-text-muted); margin-bottom: 6px; }
        .perm-presets { display: flex; gap: 6px; flex-wrap: wrap; }
        .perm-acl {
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            overflow: clip;
        }
        .perm-row {
            display: flex; align-items: center; justify-content: space-between;
            gap: 8px; padding: 10px 14px;
            border-bottom: 1px solid var(--cms-border);
            &:last-child { border-bottom: none; }
        }
        .perm-who { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
        .perm-avatar {
            width: 28px; height: 28px; border-radius: 50%;
            display: flex; align-items: center; justify-content: center;
            font-size: .8125rem; flex-shrink: 0;
        }
        .perm-avatar--key   { background: var(--cms-warning-subtle); color: var(--cms-warning-text); }
        .perm-avatar--group { background: var(--cms-border-light); color: var(--cms-text-secondary); }
        .perm-avatar--globe { background: var(--cms-success-subtle); color: var(--cms-success-text); }
        .perm-name  { font-size: .8125rem; font-weight: 500; color: var(--cms-text); }
        .perm-sub   { font-size: .7rem; color: var(--cms-text-muted); }
        .perm-mode-preview {
            display: flex; align-items: center; gap: 8px;
            margin-top: 8px; font-size: .8125rem; color: var(--cms-text-secondary);
        }
        .perm-mode-label  { color: var(--cms-text-muted); }
        .perm-mode-chip {
            background: var(--cms-border-light); border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-sm); padding: 1px 6px;
            font-family: var(--cms-font-mono, monospace); font-size: .8rem; color: var(--cms-text);
        }
        .perm-mode-octal { font-size: .8rem; color: var(--cms-text-muted); }
        .perm-variants { display: flex; flex-direction: column; gap: 6px; }
        .perm-variant-row {
            display: flex; align-items: center; gap: 8px;
            cursor: pointer; padding: 4px 6px; border-radius: var(--cms-radius-sm);
            transition: background .1s; user-select: none;
            font-size: .8125rem; color: var(--cms-text);
            &:hover { background: var(--cms-border-light); }
        }
        .perm-variant-name { flex: 1; }
    `],
})
export class CollectionPermissionsComponent implements OnInit {
    readonly dialogRef  = inject(DialogRef);
    readonly data       = inject<{ path: string; icon?: string }>(DIALOG_DATA);
    readonly svc        = inject(MediaService);
    readonly destroyRef = inject(DestroyRef);

    path           = signal(this.data.path);
    /** Real owner display name (the creator), loaded from the info endpoint. */
    owner          = signal('…');
    /** Whether the caller may change permissions (owner OR ROLE_MEDIA_LIBRARY). */
    canManage      = signal(true);
    /** Whom the collection's group includes, in the server's words. */
    groupWords     = signal('');
    /** What the dialog shows and Apply sends: the collection's own rights until the person changes them. */
    rights         = signal<Rights>({ group: '', others: '' });
    state          = signal<'reading' | 'known' | 'unread'>('reading');
    /** The mode as it is now. */
    mode           = signal(0);
    /** Whether the person chose rights. Until then nothing is applied: a size or a file may be closed on its own. */
    chosen         = signal(false);
    /** Why the last Apply was refused. */
    refused        = signal('');
    applyToFiles   = signal(true);
    applyToCache   = signal(true);
    applyRecursive = signal(false);
    applying       = signal(false);

    readonly presets    = COLLECTION_PRESETS;
    readonly modeString = modeString;
    readonly everyoneChanges = everyoneChanges;

    readonly activePreset = computed(() => (this.state() === 'known' ? collectionPreset(this.rights()) : ''));
    readonly dirMode      = computed(() => collectionMode(this.rights()));
    readonly shownMode    = computed(() => (this.chosen() ? this.dirMode() : this.mode()));
    readonly cacheMode    = computed(() => thumbnailsMode(this.rights()));

    choose(preset: RightsPreset): void {
        this.change({ group: preset.group, others: preset.others });
    }

    setGroup(access: Access): void {
        this.change(withGroup(this.rights(), access));
    }

    setOthers(access: '' | 'r'): void {
        this.change(withOthers(this.rights(), access));
    }

    private change(rights: Rights): void {
        this.rights.set(rights);
        this.chosen.set(true);
    }

    /**
     * The rights as they are now, with nothing chosen yet; null when they could not be read. After a refusal `sent` is
     * what was asked for: when that is what stands here, the rest was refused, and the same can be applied again.
     */
    private show(mode: number | null, sent: number | null = null): void {
        this.applying.set(false);
        this.chosen.set(mode !== null && sent !== null && (mode & 0o777) === (sent & 0o777));
        this.mode.set(mode ?? 0);
        this.rights.set(rightsOf(mode ?? 0));
        this.state.set(mode === null ? 'unread' : 'known');
    }

    ngOnInit(): void {
        this.read();
    }

    private read(sent: number | null = null): void {
        this.svc.getCollectionInfo(this.path()).pipe(
            catchError(() => of(null)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(info => {
            // Real owner (the creator) + whether the caller may manage perms.
            this.owner.set(info?.ownerIsMe ? 'You' : info?.owner ?? 'No name');
            this.canManage.set(info?.canManage ?? true);
            this.groupWords.set(info?.groupDescription ?? '');
            this.show(info?.dirMode ?? null, sent);
        });
    }

    apply(): void {
        this.applying.set(true);
        this.refused.set('');
        const mode = this.dirMode();
        this.svc.applyCollectionPermissions({
            path:           this.path(),
            mode,
            applyToFiles:   this.applyToFiles(),
            applyRecursive: this.applyRecursive(),
            applyToCache:   this.applyToCache(),
            cacheMode:      this.cacheMode(),
        }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next:  () => { this.applying.set(false); this.dialogRef.close('applied'); },
            // Some of it may be done all the same: the rights are read again, so the dialog shows what is.
            error: (err: unknown) => { this.refused.set(failureWords(err)); this.read(mode); },
        });
    }
}
