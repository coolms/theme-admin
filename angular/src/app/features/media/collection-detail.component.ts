import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Store } from '@ngxs/store';
import { CoolmsEditorComponent } from '@coolms/editor-angular';
import { MediaService } from './media.service';
import { NodeMetaDto } from './media.types';
import { LocaleSwitcherComponent, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { failureWords } from '../../shared/failure-words';
import { AppConfigState } from '@coolms/core-angular';
/**
 * Properties panel for a media COLLECTION (directory). Edits the directory
 * Node's localized title + description through the SAME resolve-on-read /
 * scope-on-write model as the asset panel -- directories are VFS Nodes, so the
 * generic `PATCH/GET /vfs/files?path=&locale=` already resolves/scopes those
 * fields (no Media-specific backend). One panel-level locale switcher; switching
 * lazily reloads the node for that locale; save scopes the write.
 *
 * Title/description (not alt/caption) because a folder isn't an image.
 */
@Component({
    selector: 'app-collection-detail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ReactiveFormsModule, LocaleSwitcherComponent, CoolmsEditorComponent],
    template: `
        <div class="coll-detail p-3">
            <div class="coll-path small text-muted mb-2" [title]="path()">
                <i class="bi bi-folder2-open me-1"></i>{{ name() || path() }}
            </div>

            <app-locale-switcher
                [activeLocale]="activeLocale()"
                [dirty]="dirty()"
                [loading]="loading()"
                (localeChange)="switchLocale($event)" />

            <div [attr.inert]="loading() ? '' : null" data-test="words">
            <label class="form-label small fw-semibold mb-1">Title</label>
            <input type="text"
                   class="form-control form-control-sm"
                   [formControl]="titleControl"
                   [readonly]="!canWrite()"
                   [placeholder]="titlePlaceholder()" />

            <div class="mt-2">
                <label class="form-label small fw-semibold mb-1">Description</label>
                <!-- Rich (comment profile: bold/italic/link). The editor has no
                     read-only mode, so when the user can't write we render the
                     resolved value as static HTML instead. mountKey remounts on
                     path/locale change so it re-seeds. -->
                @if (canWrite()) {
                    <coolms-editor
                        class="cms-inline-editor"
                        profile="comment"
                        [content]="descriptionHtml()"
                        [mountKey]="descMountKey()"
                        (contentChange)="onDescriptionChange($event)" />
                } @else if (descriptionHtml()) {
                    <div class="cms-desc-readonly form-control form-control-sm bg-light"
                         [innerHTML]="descriptionHtml()"></div>
                } @else if (known()) {
                    <div class="small text-muted fst-italic">No description.</div>
                }
            </div>
            </div>

            @if (!known() && !loading()) {
                <div class="cms-field-error mt-2" role="alert">
                    The title and description could not be read, so they cannot be changed here.
                </div>
            }

            @if (known() && !canWrite()) {
                <div class="small text-muted mt-2">
                    <i class="bi bi-lock-fill me-1"></i>You don't have permission to edit this collection.
                </div>
            }

            <div class="d-flex gap-2 mt-3 justify-content-end">
                <button type="button" class="cms-btn cms-btn-primary"
                        (click)="save()" [disabled]="saving() || loading() || !canWrite()">
                    <i class="bi bi-check-lg"></i>
                    {{ saving() ? 'Saving…' : 'Save' }}
                </button>
            </div>
        </div>
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
        .coll-detail { flex: 1; overflow-y: auto; min-height: 0; }
        .coll-path { word-break: break-all; }
    `],
})
export class CollectionDetailComponent {
    readonly path = input.required<string>();
    readonly name = input<string>('');
    /** Emitted after a successful save (parent may refresh the collections tree). */
    readonly saved = output<void>();

    readonly activeLocale = signal<string>('en');
    readonly loading      = signal(false);
    readonly saving       = signal(false);
    readonly dirty        = signal(false);
    /** Whether the current user may write this directory Node (from the load). */
    readonly canWrite     = signal(true);
    /** Whether this collection's own words have been read. */
    readonly known        = signal(false);

    readonly titleControl       = new FormControl<string>('', { nonNullable: true });
    readonly descriptionControl = new FormControl<string>('', { nonNullable: true });

    /** Seed HTML for the rich Description editor (set on populate). */
    readonly descriptionHtml = signal<string>('');
    /** Remount key -- bumps on path/locale change so the editor re-seeds. */
    readonly descMountKey = computed<string>(() => `${this.path()}:${this.activeLocale()}`);

    /** Canonical default-locale values -- the fallback hint shown on non-default tabs. */
    private readonly canonical = signal<NodeMetaDto>({ title: null, description: null, canWrite: true });

    private readonly svc       = inject(MediaService);
    private readonly store     = inject(Store);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toast     = inject(ToastService);

    readonly defaultLocale = computed((): string => {
        const m = this.store.selectSnapshot(AppConfigState.manifest);
        return m?.platformDefaults?.locale ?? m?.supportedLocales?.[0]?.code ?? 'en';
    });

    readonly titlePlaceholder = computed((): string => {
        if (this.activeLocale() === this.defaultLocale()) return 'Collection title…';
        const def = this.canonical().title;
        return def ? `Falls back to ${this.defaultLocale().toUpperCase()}: “${def}”` : 'No default-locale value';
    });

    constructor() {
        // New collection selected -> reset to default locale and load it.
        effect(() => {
            const p = this.path();
            if (!p) return;
            untracked(() => {
                this.activeLocale.set(this.defaultLocale());
                // Nothing to save until its own words are here: another collection's must never be written into it.
                this.known.set(false);
                this.populate({ title: null, description: null, canWrite: false });
                this.load(this.defaultLocale(), /* isCanonical */ true);
            });
        });

        // Asked about before the panel shows something else, the page is left or the tab is closed.
        this.destroyRef.onDestroy(inject(UnsavedChangesService).watch(this, () => this.unsaved(), {
            save: () => this.save(),
            name: () => this.name() || undefined,
        }));

        for (const ctrl of [this.titleControl, this.descriptionControl]) {
            ctrl.valueChanges
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(() => {
                    this.changes++;
                    this.dirty.set(true);
                });
        }
    }

    /**
     * Words to ask about. While another language loads there are none: those shown were let go, and nothing can be typed.
     * They count again when that language cannot be read and the one before stays.
     */
    private unsaved(): boolean {
        return this.dirty() && !this.loading();
    }

    /** Load the node meta for a locale and populate the controls. */
    private load(locale: string, isCanonical = false, before = locale): void {
        const path = this.path();
        const here = (): boolean => this.path() === path && this.activeLocale() === locale;
        this.loading.set(true);
        this.svc.getNodeMeta(path, locale)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: meta => {
                    if (!here()) return;
                    this.loading.set(false);
                    this.known.set(true);
                    if (isCanonical) this.canonical.set(meta);
                    this.populate(meta);
                },
                // The words shown are still those of the language before: a save must not write them into this one.
                error: () => {
                    if (!here()) return;
                    this.loading.set(false);
                    this.descriptionHtml.set(this.descriptionControl.value);
                    this.activeLocale.set(before);
                },
            });
    }

    /** How many changes were made, so a save can tell whether one came after it was sent. */
    private changes = 0;

    private populate(meta: NodeMetaDto): void {
        this.titleControl.setValue(meta.title ?? '', { emitEvent: false });
        this.descriptionControl.setValue(meta.description ?? '', { emitEvent: false });
        this.descriptionHtml.set(meta.description ?? '');
        this.canWrite.set(meta.canWrite);
        this.dirty.set(false);
    }

    /** Rich-editor (comment profile) wrote HTML -> mirror into the save control. */
    onDescriptionChange(html: string): void {
        if (this.descriptionControl.value === html) return;
        this.descriptionControl.setValue(html); // emits → marks dirty
    }

    switchLocale(locale: string): void {
        if (locale === this.activeLocale()) return;
        if (this.dirty()
            && !confirm(`Discard unsaved changes for ${this.activeLocale().toUpperCase()}?`)) {
            return;
        }
        const before = this.activeLocale();
        this.activeLocale.set(locale);
        this.load(locale, locale === this.defaultLocale(), before);
    }

    /** Saves the words shown; true once saved. */
    save(): Promise<boolean> {
        // While a language loads, the words shown are those of the one before.
        if (this.loading()) return Promise.resolve(false);
        this.saving.set(true);
        const sent = this.changes;
        const path = this.path();
        const locale = this.activeLocale();
        return new Promise(done => this.svc.updateNodeMeta(path, {
            title:       this.titleControl.value,
            description: this.descriptionControl.value,
        }, locale).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: meta => {
                this.saving.set(false);
                const here = this.path() === path;
                if (here && locale === this.defaultLocale()) this.canonical.set(meta);
                // Not over words typed while the save ran, nor over another collection or language opened meanwhile.
                if (here && this.changes === sent && this.activeLocale() === locale) this.populate(meta);
                this.saved.emit();
                done(true);
            },
            error: (err: unknown) => {
                this.saving.set(false);
                this.toast.error(failureWords(err));
                done(false);
            },
        }));
    }
}
