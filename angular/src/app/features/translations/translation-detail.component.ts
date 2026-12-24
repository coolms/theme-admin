import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    computed,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { filter, switchMap } from 'rxjs';
import { type TranslationCatalogueDto, type TranslationCatalogueEntryDto } from './translations.types';
import { TranslationsApiService } from './translations-api.service';
import { ErrorHandlerService } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    PageActionsService,
    PageFooterService,
    PageTitleService,
    PageToolbarComponent,
    ToastService,
    UnsavedChangesService,
    type ToolbarAction,
} from '@coolms/ui-angular';

/**
 * Local editor row state. `override` is the mutable input value;
 * `serverOverride` is what the server last returned. `dirty` is
 * recomputed on every keystroke -- cleared input + no server
 * override is still pristine (not dirty), cleared input + server
 * override is dirty (revert this row), etc.
 */
export interface EditorRow {
    readonly key:            string;
    readonly baseline:       string;
    /** Server-returned override; null means baseline-only. */
    readonly serverOverride: string | null;
    /** Current input value. Empty string = "no override" (cleared). */
    override:                string;
    dirty:                   boolean;
}

/** Whether a typed override differs from the stored one; an empty field is no override. */
function overrideChanged(typed: string, stored: string | null): boolean {
    return typed.trim() === '' ? stored !== null : typed !== stored;
}

/**
 * The rows as the server answered. After a save, `sent` says what each row held when it was sent: a row typed in since
 * keeps those words, unsaved, over the ones just stored.
 */
export function answeredRows(
    entries: readonly TranslationCatalogueEntryDto[],
    shown: readonly EditorRow[],
    sent: ReadonlyMap<string, string> | null,
): EditorRow[] {
    const typed = new Map(shown.map(r => [r.key, r.override]));
    return entries.map(e => {
        const now = typed.get(e.key);
        const override = sent !== null && now !== undefined && now !== sent.get(e.key) ? now : e.override ?? '';
        return {
            key: e.key,
            baseline: e.baseline,
            serverOverride: e.override,
            override,
            dirty: overrideChanged(override, e.override),
        };
    });
}

/**
 * Translation detail slot (`TranslationDetail`).
 *
 * Mounted inside `<cms-list-layout layoutId="i18n:translation-detail">`.
 * The layout shell renders cms-page-header (icon, title, header
 * actions) + cms-page-footer; this slot owns the toolbar +
 * editor table. Title is set dynamically via `PageTitleService`
 * once the catalogue is fetched (e.g. "messages - en") so the
 * header shows the live catalogue id instead of the YAML fallback.
 *
 * **Toolbar** -- bound to `navi.toolbar.i18n.translation-detail`.
 * Save (gated on `_dirty`), Revert (gated on `_hasOverride`), Back
 * + Reload are routed through `onToolbarAction`. position: header
 * actions bridge to PageActionsService so they appear in
 * cms-page-header next to the title.
 *
 * **Edit semantics** -- empty input = "no override" (revert this
 * row to baseline). Save POSTs the full edited set; the backend
 * strips null-override rows and writes the override XLIFF to VFS
 * at `/translations/{domain}.{locale}.xlf`. Revert deletes the
 * override file entirely.
 */
@Component({
    selector: 'coolms-admin-translation-detail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FormsModule, PageToolbarComponent],
    template: `
        <app-page-toolbar
            treeSlug="navi.toolbar.i18n.translation-detail"
            [context]="toolbarContext()"
            (actionClick)="onToolbarAction($event)"
            (headerActionsChanged)="onHeaderActionsChanged($event)">
        </app-page-toolbar>

        @if (loading()) {
            <div class="editor__placeholder">Loading catalogue&hellip;</div>
        } @else if (!catalogue()) {
            <div class="editor__placeholder">Catalogue not found.</div>
        } @else {
            <div class="editor">
                <table class="editor__grid">
                    <thead>
                        <tr>
                            <th class="editor__col-key">Key</th>
                            <th class="editor__col-baseline">Baseline</th>
                            <th class="editor__col-override">Override</th>
                        </tr>
                    </thead>
                    <tbody>
                        @for (row of rows(); track row.key) {
                            <tr [class.editor__row--dirty]="row.dirty">
                                <td class="editor__col-key">
                                    <code>{{ row.key }}</code>
                                </td>
                                <td class="editor__col-baseline">
                                    @if (row.baseline) {
                                        {{ row.baseline }}
                                    } @else {
                                        <span class="editor__empty">(empty)</span>
                                    }
                                </td>
                                <td class="editor__col-override">
                                    <textarea
                                        class="editor__input cms-field"
                                        [(ngModel)]="row.override"
                                        (ngModelChange)="onRowChange(row)"
                                        [placeholder]="row.baseline || '(no baseline)'"
                                        rows="2"></textarea>
                                </td>
                            </tr>
                        }
                    </tbody>
                </table>
            </div>
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; }
        .editor {
            flex: 1;
            min-height: 0;
            overflow: auto;
            padding-bottom: 16px;
        }
        .editor__placeholder {
            padding: 24px;
            color: var(--bs-secondary-color, #6c757d);
        }
        .editor__grid {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.875rem;
        }
        .editor__grid thead th {
            position: sticky;
            top: 0;
            background: var(--bs-body-bg, #fff);
            border-bottom: 1px solid var(--bs-border-color, #dee2e6);
            text-align: left;
            font-weight: 600;
            padding: 0.5rem 0.75rem;
            color: var(--bs-secondary-color, #495057);
            z-index: 1;
        }
        .editor__grid tbody td {
            padding: 0.5rem 0.75rem;
            border-bottom: 1px solid var(--bs-border-color-translucent, #e9ecef);
            vertical-align: top;
        }
        .editor__row--dirty td { background: var(--bs-warning-bg-subtle, #fff3cd); }
        .editor__col-key      { width: 25%; }
        .editor__col-baseline { width: 35%; color: var(--bs-secondary-color, #495057); }
        .editor__col-override { width: 40%; }
        .editor__col-key code {
            background: var(--bs-secondary-bg, #e9ecef);
            padding: 0.125rem 0.375rem;
            border-radius: 3px;
            font-size: 0.75rem;
            font-family: var(--bs-font-monospace, ui-monospace, SFMono-Regular, monospace);
        }
        .editor__empty { color: var(--bs-tertiary-color, #adb5bd); font-style: italic; }
        .editor__input {
            width: 100%;
            border: 1px solid var(--bs-border-color, #ced4da);
            border-radius: var(--bs-border-radius, 0.375rem);
            padding: 0.375rem 0.5rem;
            font-family: inherit;
            font-size: 0.875rem;
            resize: vertical;
            box-sizing: border-box;
            background: var(--bs-body-bg, #fff);
            color: var(--bs-body-color, #212529);
        }
    `],
})
export class TranslationDetailComponent implements OnInit {
    private readonly translationsApi = inject(TranslationsApiService);
    private readonly route       = inject(ActivatedRoute);
    private readonly router      = inject(Router);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly toast       = inject(ToastService);
    private readonly confirmSvc  = inject(ConfirmDialogService);
    private readonly pageActions = inject(PageActionsService, { optional: true });
    private readonly pageFooter  = inject(PageFooterService,  { optional: true });
    private readonly titleSvc    = inject(PageTitleService);
    private readonly destroyRef  = inject(DestroyRef);
    private readonly unsaved     = inject(UnsavedChangesService);

    readonly catalogue = signal<TranslationCatalogueDto | null>(null);
    readonly rows      = signal<EditorRow[]>([]);
    readonly loading   = signal(true);
    readonly saving    = signal(false);

    readonly dirtyCount = computed(() => this.rows().filter(r => r.dirty).length);

    /**
     * Toolbar context for `showWhen` evaluation. `_dirty` gates Save,
     * `_hasOverride` gates Revert.
     */
    readonly toolbarContext = computed((): Record<string, unknown> => {
        const cat = this.catalogue();
        return {
            _dirty:       this.dirtyCount() > 0 && !this.saving(),
            _hasOverride: cat !== null && cat.hasOverride && !this.saving(),
        };
    });

    constructor() {
        // Back, any other page and closing the tab ask first.
        this.destroyRef.onDestroy(this.unsaved.watch(this, () => this.dirtyCount() > 0));
    }

    ngOnInit(): void {
        const id = this.route.snapshot.paramMap.get('id') ?? '';
        if (!id) {
            this.loading.set(false);
            return;
        }
        this.loadCatalogue(id);
    }

    onRowChange(row: EditorRow): void {
        row.dirty = overrideChanged(row.override, row.serverOverride);
        // Force a recompute of dirtyCount (signal-equality on array reference).
        this.rows.set([...this.rows()]);
    }

    onToolbarAction(id: string): void {
        if (id === 'save')   { this.save();   return; }
        if (id === 'revert') { this.revert(); return; }
        if (id === 'back')   { this.router.navigate(['/i18n/translations']); return; }
        if (id === 'reload') {
            void this.readAgain();
            return;
        }
    }

    /** Reads the catalogue again in place of the rows shown, after asking about those not saved. */
    private async readAgain(): Promise<void> {
        const cat = this.catalogue();
        if (cat && await this.unsaved.mayLeave()) this.loadCatalogue(cat.id);
    }

    onHeaderActionsChanged(headerActions: ToolbarAction[]): void {
        const handlers: Record<string, () => void> = {};
        for (const action of headerActions) {
            const id = action.id;
            handlers[id] = () => this.onToolbarAction(id);
        }
        this.pageActions?.register(headerActions, handlers);
    }

    private save(): void {
        const cat = this.catalogue();
        if (!cat) return;
        this.saving.set(true);

        const entries: TranslationCatalogueEntryDto[] = this.rows().map(r => ({
            key:      r.key,
            baseline: r.baseline,
            // Empty input -> null override (revert this row to baseline).
            override: r.override.trim() === '' ? null : r.override,
        }));
        const sent = new Map(this.rows().map(r => [r.key, r.override]));

        this.translationsApi.saveTranslationCatalogue(cat.id, entries)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: updated => {
                    this.applyServerState(updated, sent);
                    this.toast.success(`Saved ${cat.domain}:${cat.locale}.`);
                },
                error: (err: unknown) => {
                    this.toast.error(this.errors.humanize(err));
                    this.saving.set(false);
                },
            });
    }

    private revert(): void {
        const cat = this.catalogue();
        if (!cat) return;
        this.confirmSvc.open({
            title:        'Revert to baseline',
            message:      `Delete the VFS override for ${cat.domain}:${cat.locale}? `
                       +  'This restores the on-disk baseline messages and cannot be undone.',
            confirmLabel: 'Revert',
            danger:       true,
        }).pipe(
            filter(Boolean),
            switchMap(() => {
                this.saving.set(true);
                return this.translationsApi.deleteTranslationCatalogue(cat.id);
            }),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: () => {
                this.toast.success(`Reverted ${cat.domain}:${cat.locale} to baseline.`);
                this.loadCatalogue(cat.id);
            },
            error: (err: unknown) => {
                this.toast.error(this.errors.humanize(err));
                this.saving.set(false);
            },
        });
    }

    private loadCatalogue(id: string): void {
        this.loading.set(true);
        this.translationsApi.getTranslationCatalogue(id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: c => {
                    this.applyServerState(c);
                    this.loading.set(false);
                },
                error: (err: unknown) => {
                    this.toast.error(this.errors.humanize(err));
                    this.loading.set(false);
                },
            });
    }

    private applyServerState(cat: TranslationCatalogueDto, sent: ReadonlyMap<string, string> | null = null): void {
        this.catalogue.set(cat);
        this.rows.set(answeredRows(cat.entries ?? [], this.rows(), sent));
        this.saving.set(false);

        const stateLabel = cat.hasOverride ? 'VFS override' : 'Baseline';
        this.titleSvc.set(`${cat.domain} · ${cat.locale}`);
        this.pageFooter?.set({
            count: `${cat.entryCount} entr${cat.entryCount === 1 ? 'y' : 'ies'} · `
                 + `${cat.overrideCount} overridden · ${stateLabel}`,
        });
    }
}
