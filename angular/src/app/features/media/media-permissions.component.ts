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
import { VfsApiService } from '../vfs/vfs-api.service';
import {
    Access, everyoneChanges, IMAGE_PRESETS, imageMode, imagePreset, Rights, rightsOf, RightsPreset, withGroup, withOthers,
} from './media-rights';
import { CollectionInfo, MediaService } from './media.service';
import { MediaAssetDto } from './media.types';

@Component({
    selector: 'app-media-permissions',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CommonModule, NgClass],
    template: `
        <div class="cms-dialog" style="min-width: 440px; max-width: 500px">

            <!-- Header -->
            <div class="cms-dialog-header">
                <i class="bi" [ngClass]="'bi-' + (data.icon ?? 'key')" style="color: var(--cms-accent)"></i>
                <span style="flex:1">Permissions: {{ asset().originalFilename }}</span>
                <button type="button" class="cms-dialog-close" (click)="dialogRef.close()" title="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>

            <div class="cms-dialog-body" style="display: flex; flex-direction: column; gap: 20px">

                <!-- Parent collection context -->
                @if (parentCollection()) {
                    <div class="perm-collection-info">
                        <i class="bi bi-folder-fill" style="color: var(--cms-accent); flex-shrink: 0"></i>
                        <div>
                            <div class="perm-collection-path">{{ parentCollection()!.path }}</div>
                            <div class="perm-collection-meta">
                                {{ collectionPresetLabel() }} ·
                                <code>{{ modeString(parentCollection()!.dirMode ?? 0) }}</code>
                            </div>
                        </div>
                    </div>
                }

                @if (state() === 'unread') {
                    <div class="perm-unread" role="alert">
                        The current rights could not be read, so they cannot be changed here.
                    </div>
                }

                @if (everyoneChanges(mode()) && !chosen()) {
                    <div class="perm-unread" role="status">
                        Everyone can change this image now. Any choice here takes that away.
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

                        <!-- Owner — the uploading user (creator-owned), read-only -->
                        <div class="perm-row">
                            <div class="perm-who">
                                <div class="perm-avatar perm-avatar--key">
                                    <i class="bi bi-key-fill"></i>
                                </div>
                                <div>
                                    <div class="perm-name">{{ asset().owner || '—' }}</div>
                                    <div class="perm-sub">Owner · Full control</div>
                                </div>
                            </div>
                            <span class="perm-mode-chip">rw-</span>
                        </div>

                        <!-- Group -->
                        <div class="perm-row">
                            <div class="perm-who">
                                <div class="perm-avatar perm-avatar--group">
                                    <i class="bi bi-people-fill"></i>
                                </div>
                                <div>
                                    <div class="perm-name">{{ groupName() || 'Group' }}</div>
                                    @if (groupName()) { <div class="perm-sub">Group</div> }
                                    @if (asset().groupDescription; as words) { <div class="perm-sub">{{ words }}</div> }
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
                                <div class="perm-name">Others</div>
                            </div>
                            <div class="cms-select-wrap" style="width: auto">
                                <select class="cms-select-native" aria-label="Others"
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

                <!-- Apply to variants -->
                <div>
                    <div class="perm-section-label">Apply to</div>
                    <div class="perm-hint">Each size may have rights of its own now. Those ticked get the ones chosen above.</div>
                    <div class="perm-variants">
                        @for (variant of variantList(); track variant.name) {
                            <label class="perm-variant-row"
                                   (click)="toggleVariant(variant.name, !selectedVariants().includes(variant.name))">
                                <span class="cms-checkbox"
                                      [class.cms-checkbox--checked]="selectedVariants().includes(variant.name)">
                                    @if (selectedVariants().includes(variant.name)) {
                                        <i class="bi bi-check"></i>
                                    }
                                </span>
                                <span class="perm-variant-name">{{ variant.label }}</span>
                                @if (chosen() && selectedVariants().includes(variant.name)) {
                                    <span class="perm-mode-chip">{{ modeString(computedMode()) }}</span>
                                }
                            </label>
                        }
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
                        [disabled]="applying() || !chosen() || selectedVariants().length === 0"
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
            overflow: clip; /* clips layout overflow but NOT fixed-position children */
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
            background: var(--cms-border-light);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-sm);
            padding: 1px 6px;
            font-family: var(--cms-font-mono, monospace);
            font-size: .8rem;
            color: var(--cms-text);
        }
        .perm-mode-octal  { font-size: .8rem; color: var(--cms-text-muted); }
        .perm-variants    { display: flex; flex-direction: column; gap: 6px; }
        .perm-variant-row {
            display: flex; align-items: center; gap: 8px;
            cursor: pointer; padding: 4px 6px; border-radius: var(--cms-radius-sm);
            transition: background .1s; user-select: none;
            font-size: .8125rem; color: var(--cms-text);
            &:hover { background: var(--cms-border-light); }
        }
        .perm-variant-name { flex: 1; }
        .perm-collection-info {
            display: flex; gap: 10px; align-items: flex-start;
            background: var(--cms-border-light);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            padding: 10px 12px;
        }
        .perm-collection-path { font-size: .8125rem; font-weight: 500; color: var(--cms-text); }
        .perm-collection-meta {
            font-size: .75rem; color: var(--cms-text-muted); margin-top: 2px;
            code { font-size: .7rem; background: var(--cms-surface); border: 1px solid var(--cms-border);
                   border-radius: 3px; padding: 0 4px; margin: 0 1px; }
        }
    `],
})
export class MediaPermissionsComponent implements OnInit {
    readonly dialogRef  = inject(DialogRef);
    readonly data       = inject<{ asset: MediaAssetDto; icon?: string }>(DIALOG_DATA);
    readonly svc        = inject(MediaService);
    readonly vfsApi     = inject(VfsApiService);
    readonly destroyRef = inject(DestroyRef);

    asset            = signal(this.data.asset);
    parentCollection = signal<CollectionInfo | null>(null);

    readonly presets    = IMAGE_PRESETS;
    readonly modeString = modeString;
    readonly everyoneChanges = everyoneChanges;

    /** What the dialog shows and Apply sends: the image's own rights until the person changes them. */
    rights           = signal<Rights>({ group: '', others: '' });
    state            = signal<'reading' | 'known' | 'unread'>('reading');
    /** The mode as it is now. */
    mode             = signal(0);
    /** Whether the person chose rights. Until then nothing is applied: a size or a file may be closed on its own. */
    chosen           = signal(false);
    /** Why the last Apply was refused. */
    refused          = signal('');
    groupName        = signal('');
    applying         = signal(false);

    selectedVariants = signal<string[]>(['original', ...Object.keys(this.data.asset.variants)]);

    readonly activePreset = computed(() => (this.state() === 'known' ? imagePreset(this.rights()) : ''));
    readonly computedMode = computed(() => imageMode(this.rights()));
    readonly shownMode    = computed(() => (this.chosen() ? this.computedMode() : this.mode()));

    variantList = computed(() => {
        const asset   = this.asset();
        const entries = [{ name: 'original', label: `Original (${this.formatSize(asset.fileSize)})` }];
        for (const name of Object.keys(asset.variants)) {
            entries.push({ name, label: name.charAt(0).toUpperCase() + name.slice(1) });
        }
        return entries;
    });

    ngOnInit(): void {
        const path = this.asset().path;
        if (!path) {
            this.show(null);
            return;
        }

        const parentPath = path.slice(0, path.lastIndexOf('/'));
        if (parentPath.startsWith('/media/')) {
            this.svc.getCollectionInfo(parentPath).pipe(
                catchError(() => of(null)),
                takeUntilDestroyed(this.destroyRef),
            ).subscribe(info => this.parentCollection.set(info));
        }

        this.read(path);
    }

    private read(path: string, sent: number | null = null): void {
        this.vfsApi.statNode(path).pipe(
            catchError(() => of(null)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(node => {
            const mode = node ? parseInt(node.mode, 8) : NaN;
            this.groupName.set(node?.gname ?? '');
            this.show(Number.isNaN(mode) ? null : mode, sent);
        });
    }

    collectionPresetLabel(): string {
        const preset = this.parentCollection()?.preset;
        const labels: Record<string, string> = {
            public: 'Public', members: 'Members only', private: 'Private', secret: 'Secret',
        };
        return preset ? (labels[preset] ?? preset) : 'Custom';
    }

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

    toggleVariant(name: string, checked: boolean): void {
        this.selectedVariants.update(list =>
            checked ? [...list, name] : list.filter(v => v !== name)
        );
    }

    apply(): void {
        this.applying.set(true);
        this.refused.set('');

        // As modes, never as a preset's name: the server's presets have other names, and it refused every one of these.
        const mode   = this.computedMode();
        const custom = Object.fromEntries(this.selectedVariants().map(name => [name, mode]));

        this.svc.applyPermissions(this.asset().id, { custom }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next:  () => { this.applying.set(false); this.dialogRef.close('applied'); },
            // Some of it may be done all the same: the rights are read again, so the dialog shows what is.
            error: (err: unknown) => { this.refused.set(failureWords(err)); this.read(this.asset().path!, mode); },
        });
    }

    formatSize(bytes: number): string {
        return bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
    }
}
